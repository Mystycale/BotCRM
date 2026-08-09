import { Router, Request, Response, NextFunction } from 'express';
import { pool } from '../db';
import { logEvent } from '../events';
import {
  verifyToken,
  tokenPermission,
  isTokenRateLimited,
  countMessage,
  ApiTokenRow,
  TokenPermissions,
} from '../services/apiTokens';
import { handleWebMessage, getWebConversation } from '../services/conversation';
import { isChannelEnabled } from '../settings';
import { WIDGET_JS } from './widgetScript';

// ============================================================================
// API publica (/v1) para integraciones externas (paginas web, etc.).
// Aislada por diseño del /api interno del CRM (JWT de admin) y del /webhook
// de Meta: un token publico jamas abre rutas administrativas.
// CORS abierto SOLO en este router: los tokens no estan atados a un dominio.
// ============================================================================

export const publicApiRouter = Router();

type AuthedRequest = Request & { apiToken?: ApiTokenRow & { token_hash: string } };

// CORS + preflight (antes de la auth, para que el navegador pueda preguntar).
publicApiRouter.use((req: Request, res: Response, next: NextFunction) => {
  res.setHeader('Access-Control-Allow-Origin', '*');
  res.setHeader('Access-Control-Allow-Methods', 'GET, POST, OPTIONS');
  res.setHeader('Access-Control-Allow-Headers', 'Content-Type, Authorization');
  res.setHeader('Access-Control-Max-Age', '86400');
  if (req.method === 'OPTIONS') {
    res.status(204).end();
    return;
  }
  next();
});

// Indice autodocumentado de la API (publico, sin datos sensibles): permite a
// cualquier integracion descubrir los endpoints sin depender del widget.
publicApiRouter.get('/', (_req: Request, res: Response) => {
  res.json({
    name: 'BotCRM Public API',
    version: 1,
    auth: "Header 'Authorization: Bearer <token>' en todos los endpoints salvo este indice y /v1/widget.js",
    rate_limit: 'Limite de solicitudes por minuto por token; al excederlo responde 429 con Retry-After',
    endpoints: [
      {
        method: 'POST',
        path: '/v1/chat/messages',
        permission: 'chat: read_write',
        body: { visitor_id: 'string 8-64 [A-Za-z0-9_-] (identidad estable del visitante)', message: 'string 1-4000', name: 'string opcional' },
        returns: { reply: 'respuesta del bot o null', bot_active: 'boolean', status: 'ok|paused|blocked|empty|error', opportunity_id: 'number' },
      },
      {
        method: 'GET',
        path: '/v1/chat/messages?visitor_id=...&after_id=0',
        permission: 'chat: read',
        returns: { bot_active: 'boolean', opportunity_id: 'number|null', messages: '[{id, from: visitor|bot|humano, text, at}]' },
        note: 'Polling de la conversacion del visitante; trae tambien las respuestas manuales del asesor humano.',
      },
      {
        method: 'GET',
        path: '/v1/stock',
        permission: 'stock: read',
        returns: { services: '[...]', products: '[... con available]', combos: '[... vigentes, con items]' },
      },
      {
        method: 'GET',
        path: '/v1/widget.js',
        permission: 'ninguno (script publico)',
        note: 'Widget embebible. Atributos: data-token (requerido), data-mode="floating|inline", data-container="#selector" (inline), data-title, data-color, data-height (inline), data-api.',
      },
    ],
  });
});

// El script del widget es publico (se carga via <script src>); el token va
// como data-attribute y lo valida cada llamada que el widget hace despues.
publicApiRouter.get('/widget.js', (_req: Request, res: Response) => {
  res.setHeader('Content-Type', 'application/javascript; charset=utf-8');
  res.setHeader('Cache-Control', 'public, max-age=300');
  res.send(WIDGET_JS);
});

// Autenticacion por token Bearer (consulta a la base en cada solicitud:
// borrar/revocar un token lo invalida de inmediato, sin cache).
publicApiRouter.use(async (req: AuthedRequest, res: Response, next: NextFunction) => {
  const header = req.headers.authorization || '';
  const raw = header.startsWith('Bearer ') ? header.slice(7).trim() : '';
  const token = await verifyToken(raw);
  if (!token) {
    res.status(401).json({ error: 'Token invalido o revocado' });
    return;
  }
  if (isTokenRateLimited(token.id)) {
    res.setHeader('Retry-After', '60');
    res.status(429).json({ error: 'Limite de solicitudes alcanzado para este token; intenta en un minuto' });
    return;
  }
  req.apiToken = token;
  next();
});

function requirePerm(moduleId: keyof TokenPermissions, level: 'read' | 'read_write') {
  return (req: AuthedRequest, res: Response, next: NextFunction) => {
    const perm = tokenPermission(req.apiToken!, moduleId);
    const ok = level === 'read' ? perm !== 'none' : perm === 'read_write';
    if (!ok) {
      res.status(403).json({ error: `El token no tiene permiso ${level === 'read' ? 'de lectura' : 'de escritura'} sobre ${moduleId}` });
      return;
    }
    next();
  };
}

const VISITOR_ID_RE = /^[A-Za-z0-9_-]{8,64}$/;

// ---- Chat -------------------------------------------------------------------

// Enviar un mensaje como visitante web y recibir la respuesta del bot.
publicApiRouter.post('/chat/messages', requirePerm('chat', 'read_write'), async (req: AuthedRequest, res: Response) => {
  const { visitor_id, message, name } = req.body as { visitor_id?: string; message?: string; name?: string };
  if (!visitor_id || typeof visitor_id !== 'string' || !VISITOR_ID_RE.test(visitor_id)) {
    res.status(400).json({ error: 'visitor_id invalido (8-64 caracteres alfanumericos, guiones o guion bajo)' });
    return;
  }
  if (!message || typeof message !== 'string' || !message.trim() || message.length > 4000) {
    res.status(400).json({ error: 'message requerido (1 a 4000 caracteres)' });
    return;
  }
  // Canal web apagado desde Ajustes: no se recibe ni responde ningun mensaje.
  if (!(await isChannelEnabled('web'))) {
    res.status(403).json({ error: 'El canal web está desactivado' });
    return;
  }
  const visitorName = typeof name === 'string' && name.trim() ? name.trim().slice(0, 120) : null;
  countMessage(req.apiToken!.id);

  try {
    const result = await handleWebMessage(visitor_id, visitorName, message.trim());
    res.json({
      reply: result.reply,
      bot_active: result.botActive,
      status: result.status,
      opportunity_id: result.opportunityId,
    });
  } catch (e) {
    await logEvent('web_api', 'error', (e as Error).message);
    res.status(500).json({ error: 'Error interno procesando el mensaje' });
  }
});

// Poll de la conversacion del visitante (para recibir respuestas del asesor
// humano cuando el bot esta pausado). Solo devuelve mensajes de ESE visitante.
publicApiRouter.get('/chat/messages', requirePerm('chat', 'read'), async (req: AuthedRequest, res: Response) => {
  const visitorId = String(req.query.visitor_id || '');
  const afterId = Number(req.query.after_id) || 0;
  if (!VISITOR_ID_RE.test(visitorId)) {
    res.status(400).json({ error: 'visitor_id invalido' });
    return;
  }
  if (!Number.isInteger(afterId) || afterId < 0) {
    res.status(400).json({ error: 'after_id invalido' });
    return;
  }
  const convo = await getWebConversation(visitorId, afterId);
  res.json({
    bot_active: convo.botActive,
    opportunity_id: convo.opportunityId,
    messages: convo.messages.map((m) => ({
      id: m.id,
      from: m.sender === 'cliente' ? 'visitor' : m.sender, // bot | humano
      text: m.content,
      at: m.created_at,
    })),
  });
});

// ---- Stock (solo lectura) ----------------------------------------------------

publicApiRouter.get('/stock', requirePerm('stock', 'read'), async (_req: AuthedRequest, res: Response) => {
  const { rows: items } = await pool.query(
    `SELECT id, kind, name, description, price, stock_qty, discount
     FROM stock_items WHERE active = true ORDER BY kind, name`
  );
  const { rows: combos } = await pool.query(
    `SELECT id, name, description, price, limited_time, expires_at FROM combos
     WHERE active = true AND (limited_time = false OR expires_at IS NULL OR expires_at > now())
     ORDER BY name`
  );
  const { rows: comboItems } = combos.length
    ? await pool.query(
        `SELECT ci.combo_id, ci.quantity, si.name FROM combo_items ci
         JOIN stock_items si ON si.id = ci.item_id WHERE ci.combo_id = ANY($1::int[])`,
        [combos.map((c) => c.id)]
      )
    : { rows: [] };
  res.json({
    services: items.filter((i) => i.kind === 'servicio'),
    products: items
      .filter((i) => i.kind === 'producto')
      .map((p) => ({ ...p, available: p.stock_qty === null || p.stock_qty > 0 })),
    combos: combos.map((c) => ({
      ...c,
      items: comboItems.filter((ci) => ci.combo_id === c.id).map((ci) => ({ name: ci.name, quantity: ci.quantity })),
    })),
  });
});

import { Router, Request, Response } from 'express';
import { pool } from '../db';
import { login, loginVisit, requireAuth } from '../auth';
import { getAllSettings, saveSettings, EDITABLE_KEYS, isChannelEnabled } from '../settings';
import { sendText } from '../services/whatsapp';
import { sendTelegramText } from '../services/telegram';
import { setManualPause, onHumanMessage, getBotStatus } from '../services/pause';
import { createAppointment } from '../services/calendar';
import { createToken, listTokens, deleteToken, sanitizePermissions } from '../services/apiTokens';
import {
  listProviders,
  createProvider,
  updateProvider,
  deleteProvider,
  usagesUsingProvider,
  getAssignments,
  saveAssignments,
  providerExists,
  Assignments,
  AiUsage,
} from '../services/aiProviders';
import { regenerateSummary } from '../services/summary';
import { emit } from '../sockets';
import { logEvent } from '../events';

export const apiRouter = Router();

// Devuelve el id numerico de la ruta o responde 400 si no es un entero valido.
// Evita que valores basura lleguen a Postgres y generen errores no capturados.
function idParam(req: Request, res: Response): number | null {
  const id = Number(req.params.id);
  if (!Number.isInteger(id) || id < 1 || id > 2147483647) {
    res.status(400).json({ error: 'Id invalido' });
    return null;
  }
  return id;
}

function isValidDate(value: string): boolean {
  return !Number.isNaN(Date.parse(value));
}

apiRouter.post('/auth/login', login);
apiRouter.post('/auth/visit', loginVisit);
apiRouter.use(requireAuth);

// ---- Tablero Kanban ----
apiRouter.get('/board', async (_req: Request, res: Response) => {
  const { rows } = await pool.query(
    `SELECT o.*, c.wa_id, c.name AS contact_name, c.channel,
            COALESCE(b.is_paused, false) AS bot_paused,
            (SELECT content FROM messages m WHERE m.opportunity_id = o.id ORDER BY m.created_at DESC LIMIT 1) AS last_message,
            (SELECT created_at FROM messages m WHERE m.opportunity_id = o.id ORDER BY m.created_at DESC LIMIT 1) AS last_message_at
     FROM opportunities o
     JOIN contacts c ON c.id = o.contact_id
     LEFT JOIN bot_status b ON b.contact_id = c.id
     ORDER BY COALESCE((SELECT created_at FROM messages m WHERE m.opportunity_id = o.id ORDER BY m.created_at DESC LIMIT 1), o.created_at) DESC`
  );
  res.json(rows);
});

apiRouter.post('/opportunities', async (req: Request, res: Response) => {
  const { contact_id } = req.body as { contact_id?: number };
  if (!Number.isInteger(contact_id)) {
    res.status(400).json({ error: 'contact_id requerido (entero)' });
    return;
  }
  const { rows } = await pool.query(
    `INSERT INTO opportunities (contact_id, stage) VALUES ($1, 'nuevo') RETURNING id`,
    [contact_id]
  );
  const { rows: full } = await pool.query(
    `SELECT o.*, c.wa_id, c.name AS contact_name FROM opportunities o
     JOIN contacts c ON c.id = o.contact_id WHERE o.id = $1`,
    [rows[0].id]
  );
  emit('opportunity:new', full[0]);
  res.status(201).json(full[0]);
});

apiRouter.patch('/opportunities/:id', async (req: Request, res: Response) => {
  const id = idParam(req, res);
  if (id === null) return;
  const { stage, summary } = req.body as { stage?: string; summary?: string };
  if (stage) {
    if (!['nuevo', 'en_conversacion', 'ganado', 'perdido'].includes(stage)) {
      res.status(400).json({ error: 'Etapa invalida' });
      return;
    }
    const closed = stage === 'ganado' || stage === 'perdido';
    await pool.query(
      `UPDATE opportunities SET stage = $1, closed_at = ${closed ? 'now()' : 'NULL'} WHERE id = $2`,
      [stage, id]
    );
  }
  if (summary !== undefined) {
    await pool.query('UPDATE opportunities SET summary = $1 WHERE id = $2', [summary, id]);
  }
  const { rows } = await pool.query(
    `SELECT o.*, c.wa_id, c.name AS contact_name FROM opportunities o
     JOIN contacts c ON c.id = o.contact_id WHERE o.id = $1`,
    [id]
  );
  if (rows.length === 0) {
    res.status(404).json({ error: 'Oportunidad no encontrada' });
    return;
  }
  emit('opportunity:update', rows[0]);
  res.json(rows[0]);
});

apiRouter.get('/opportunities/:id/messages', async (req: Request, res: Response) => {
  const id = idParam(req, res);
  if (id === null) return;
  const { rows: opp } = await pool.query(
    `SELECT o.*, c.wa_id, c.name AS contact_name, c.channel, COALESCE(b.is_paused,false) AS bot_paused, b.paused_reason
     FROM opportunities o
     JOIN contacts c ON c.id = o.contact_id
     LEFT JOIN bot_status b ON b.contact_id = c.id
     WHERE o.id = $1`,
    [id]
  );
  if (opp.length === 0) {
    res.status(404).json({ error: 'Oportunidad no encontrada' });
    return;
  }
  const { rows: messages } = await pool.query(
    'SELECT * FROM messages WHERE opportunity_id = $1 ORDER BY created_at ASC',
    [id]
  );
  res.json({ opportunity: opp[0], messages });
});

// Envio manual desde el CRM: pausa el bot 2 min para ese contacto.
apiRouter.post('/opportunities/:id/messages', async (req: Request, res: Response) => {
  const id = idParam(req, res);
  if (id === null) return;
  const { text } = req.body as { text?: string };
  if (!text || typeof text !== 'string' || !text.trim()) {
    res.status(400).json({ error: 'Texto requerido' });
    return;
  }
  if (text.length > 4000) {
    res.status(400).json({ error: 'El mensaje supera el limite de 4000 caracteres de WhatsApp' });
    return;
  }
  const { rows } = await pool.query(
    `SELECT o.id, o.contact_id, c.wa_id, c.channel FROM opportunities o JOIN contacts c ON c.id = o.contact_id WHERE o.id = $1`,
    [id]
  );
  if (rows.length === 0) {
    res.status(404).json({ error: 'Oportunidad no encontrada' });
    return;
  }
  const opp = rows[0];
  // Canal apagado desde Ajustes: no se envia por su API (WhatsApp o Telegram).
  if (opp.channel !== 'web' && !(await isChannelEnabled(opp.channel))) {
    res.status(409).json({ error: `El canal ${opp.channel} está desactivado en Ajustes; reactivalo para enviar mensajes.` });
    return;
  }
  const outTag = opp.channel === 'telegram' ? 'telegram_out' : 'whatsapp_out';
  try {
    let waId: string | null = null;
    if (opp.channel === 'web') {
      // Canal web: no hay envio saliente; el widget recibe el mensaje al hacer
      // polling de la conversacion. Solo se persiste y se emite al CRM.
      await logEvent('web_api', 'ok', `Mensaje manual del asesor para visitante web (oportunidad ${id})`);
    } else if (opp.channel === 'telegram') {
      waId = await sendTelegramText(opp.wa_id, text.trim());
      await logEvent('telegram_out', 'ok', `Mensaje manual enviado a ${opp.wa_id}`);
    } else {
      waId = await sendText(opp.wa_id, text.trim());
      await logEvent('whatsapp_out', 'ok', `Mensaje manual enviado a ${opp.wa_id}`);
    }
    const ins = await pool.query(
      `INSERT INTO messages (opportunity_id, direction, sender, type, content, wa_message_id)
       VALUES ($1, 'out', 'humano', 'text', $2, $3) RETURNING *`,
      [id, text.trim(), waId]
    );
    emit('message:new', { opportunityId: id, message: ins.rows[0] });
    await onHumanMessage(opp.contact_id);
    void regenerateSummary(id);
    res.status(201).json(ins.rows[0]);
  } catch (e) {
    await logEvent(outTag, 'error', (e as Error).message);
    res.status(502).json({ error: (e as Error).message });
  }
});

// ---- Conversaciones (una fila por contacto, con su hilo mas reciente) ----
apiRouter.get('/conversations', async (_req: Request, res: Response) => {
  const { rows } = await pool.query(
    `SELECT c.id AS contact_id, c.name, c.wa_id, c.channel,
            COALESCE(b.is_paused, false) AS bot_paused, b.paused_reason,
            o.id AS opportunity_id, o.stage,
            lm.content AS last_message, lm.sender AS last_sender, lm.created_at AS last_message_at
     FROM contacts c
     LEFT JOIN bot_status b ON b.contact_id = c.id
     LEFT JOIN LATERAL (
       SELECT id, stage FROM opportunities WHERE contact_id = c.id ORDER BY created_at DESC LIMIT 1
     ) o ON true
     LEFT JOIN LATERAL (
       SELECT content, sender, created_at FROM messages WHERE opportunity_id = o.id ORDER BY created_at DESC LIMIT 1
     ) lm ON true
     ORDER BY COALESCE(lm.created_at, c.created_at) DESC`
  );
  res.json(rows);
});

// ---- Contactos ----
apiRouter.get('/contacts', async (_req: Request, res: Response) => {
  const { rows } = await pool.query(
    `SELECT c.*, COALESCE(b.is_paused, false) AS bot_paused, b.paused_reason,
            (SELECT COUNT(*)::int FROM opportunities o WHERE o.contact_id = c.id) AS opportunities_count
     FROM contacts c LEFT JOIN bot_status b ON b.contact_id = c.id
     ORDER BY c.created_at DESC`
  );
  res.json(rows);
});

apiRouter.get('/contacts/:id', async (req: Request, res: Response) => {
  const id = idParam(req, res);
  if (id === null) return;
  const { rows: contact } = await pool.query('SELECT * FROM contacts WHERE id = $1', [id]);
  if (contact.length === 0) {
    res.status(404).json({ error: 'Contacto no encontrado' });
    return;
  }
  const { rows: opportunities } = await pool.query(
    'SELECT * FROM opportunities WHERE contact_id = $1 ORDER BY created_at DESC',
    [id]
  );
  const status = await getBotStatus(id);
  res.json({ ...contact[0], opportunities, bot_status: status });
});

// Edicion de datos del cliente. El wa_id (numero de WhatsApp) es inmutable:
// es el identificador con el que Meta enruta la conversacion.
apiRouter.patch('/contacts/:id', async (req: Request, res: Response) => {
  const id = idParam(req, res);
  if (id === null) return;
  const { name, email, company, notes, custom_fields } = req.body as {
    name?: string;
    email?: string;
    company?: string;
    notes?: string;
    custom_fields?: Record<string, string>;
  };
  if ('wa_id' in req.body) {
    res.status(400).json({ error: 'El numero de WhatsApp (wa_id) no se puede modificar' });
    return;
  }
  const { rows: existing } = await pool.query('SELECT id FROM contacts WHERE id = $1', [id]);
  if (existing.length === 0) {
    res.status(404).json({ error: 'Contacto no encontrado' });
    return;
  }
  await pool.query(
    `UPDATE contacts SET
       name = COALESCE($1, name),
       email = COALESCE($2, email),
       company = COALESCE($3, company),
       notes = COALESCE($4, notes),
       custom_fields = COALESCE($5::jsonb, custom_fields)
     WHERE id = $6`,
    [
      typeof name === 'string' ? name : null,
      typeof email === 'string' ? email : null,
      typeof company === 'string' ? company : null,
      typeof notes === 'string' ? notes : null,
      custom_fields !== undefined ? JSON.stringify(custom_fields) : null,
      id,
    ]
  );
  const { rows } = await pool.query('SELECT * FROM contacts WHERE id = $1', [id]);
  emit('contact:update', rows[0]);
  await logEvent('db', 'ok', `Datos del cliente #${id} actualizados`);
  res.json(rows[0]);
});

apiRouter.post('/contacts/:id/pause', async (req: Request, res: Response) => {
  const id = idParam(req, res);
  if (id === null) return;
  const { paused } = req.body as { paused?: boolean };
  await setManualPause(id, Boolean(paused));
  res.json({ contact_id: id, is_paused: Boolean(paused) });
});

// ---- Ajustes ----
apiRouter.get('/settings', async (_req: Request, res: Response) => {
  res.json(await getAllSettings());
});

apiRouter.put('/settings', async (req: Request, res: Response) => {
  const values = req.body as Record<string, string>;
  const invalid = Object.keys(values).filter((k) => !(k in EDITABLE_KEYS));
  if (invalid.length > 0) {
    res.status(400).json({ error: `Claves invalidas: ${invalid.join(', ')}` });
    return;
  }
  for (const jsonKey of ['modules_config', 'channels_config'] as const) {
    if (values[jsonKey] !== undefined) {
      try {
        JSON.parse(values[jsonKey]);
      } catch {
        res.status(400).json({ error: `${jsonKey} debe ser JSON valido` });
        return;
      }
    }
  }
  await saveSettings(values);
  emit('settings:update', {});
  res.json(await getAllSettings());
});

// ---- Proyectos (solo admin; el bot solo los lee via tools) ----
const PROJECT_STATUSES = ['pendiente', 'en_desarrollo', 'en_revision', 'finalizado', 'cancelado'];

apiRouter.get('/projects', async (_req: Request, res: Response) => {
  const { rows } = await pool.query(
    `SELECT p.*, c.name AS contact_name, c.wa_id
     FROM projects p JOIN contacts c ON c.id = p.contact_id
     ORDER BY p.updated_at DESC`
  );
  res.json(rows);
});

apiRouter.post('/projects', async (req: Request, res: Response) => {
  const { contact_id, name, description, status, custom_fields } = req.body as {
    contact_id?: number;
    name?: string;
    description?: string;
    status?: string;
    custom_fields?: Record<string, string>;
  };
  if (!Number.isInteger(contact_id) || !name || typeof name !== 'string') {
    res.status(400).json({ error: 'contact_id (entero) y name son requeridos' });
    return;
  }
  if (status && !PROJECT_STATUSES.includes(status)) {
    res.status(400).json({ error: 'Estado invalido' });
    return;
  }
  const { rows } = await pool.query(
    `INSERT INTO projects (contact_id, name, description, status, custom_fields)
     VALUES ($1, $2, $3, $4, $5) RETURNING id`,
    [contact_id, name, description || '', status || 'pendiente', JSON.stringify(custom_fields || {})]
  );
  const { rows: full } = await pool.query(
    `SELECT p.*, c.name AS contact_name, c.wa_id FROM projects p
     JOIN contacts c ON c.id = p.contact_id WHERE p.id = $1`,
    [rows[0].id]
  );
  emit('project:new', full[0]);
  await logEvent('projects', 'ok', `Proyecto creado: "${name}" para ${full[0].contact_name || full[0].wa_id}`);
  res.status(201).json(full[0]);
});

apiRouter.patch('/projects/:id', async (req: Request, res: Response) => {
  const id = idParam(req, res);
  if (id === null) return;
  const { name, description, status, custom_fields } = req.body as {
    name?: string;
    description?: string;
    status?: string;
    custom_fields?: Record<string, string>;
  };
  if (status && !PROJECT_STATUSES.includes(status)) {
    res.status(400).json({ error: 'Estado invalido' });
    return;
  }
  const { rows: existing } = await pool.query('SELECT * FROM projects WHERE id = $1', [id]);
  if (existing.length === 0) {
    res.status(404).json({ error: 'Proyecto no encontrado' });
    return;
  }
  const finished = status === 'finalizado';
  await pool.query(
    `UPDATE projects SET
       name = COALESCE($1, name),
       description = COALESCE($2, description),
       status = COALESCE($3, status),
       custom_fields = COALESCE($4::jsonb, custom_fields),
       finished_at = CASE
         WHEN $3 = 'finalizado' AND finished_at IS NULL THEN now()
         WHEN $3 IS NOT NULL AND $3 <> 'finalizado' THEN NULL
         ELSE finished_at
       END,
       updated_at = now()
     WHERE id = $5`,
    [
      name || null,
      description !== undefined ? description : null,
      status || null,
      custom_fields !== undefined ? JSON.stringify(custom_fields) : null,
      id,
    ]
  );
  const { rows } = await pool.query(
    `SELECT p.*, c.name AS contact_name, c.wa_id FROM projects p
     JOIN contacts c ON c.id = p.contact_id WHERE p.id = $1`,
    [id]
  );
  emit('project:update', rows[0]);
  await logEvent('projects', 'ok', `Proyecto #${id} actualizado${status ? ` (${status})` : ''}${finished ? ' — finalizado' : ''}`);
  res.json(rows[0]);
});

apiRouter.delete('/projects/:id', async (req: Request, res: Response) => {
  const id = idParam(req, res);
  if (id === null) return;
  await pool.query('DELETE FROM projects WHERE id = $1', [id]);
  emit('project:delete', { id });
  await logEvent('projects', 'ok', `Proyecto #${id} eliminado`);
  res.json({ ok: true });
});

// ---- Calendario ----
apiRouter.get('/appointments', async (req: Request, res: Response) => {
  const { from, to } = req.query as { from?: string; to?: string };
  if ((from && !isValidDate(from)) || (to && !isValidDate(to))) {
    res.status(400).json({ error: 'Fechas invalidas' });
    return;
  }
  const params: string[] = [];
  let where = '';
  if (from) {
    params.push(from);
    where += ` AND a.scheduled_at >= $${params.length}::timestamptz`;
  }
  if (to) {
    params.push(to);
    where += ` AND a.scheduled_at < $${params.length}::timestamptz`;
  }
  const { rows } = await pool.query(
    `SELECT a.*, c.name AS contact_name, c.wa_id FROM appointments a
     JOIN contacts c ON c.id = a.contact_id
     WHERE true${where}
     ORDER BY a.scheduled_at ASC`,
    params
  );
  res.json(rows);
});

apiRouter.post('/appointments', async (req: Request, res: Response) => {
  const { contact_id, opportunity_id, title, scheduled_at, duration_minutes, notes } = req.body as {
    contact_id?: number;
    opportunity_id?: number;
    title?: string;
    scheduled_at?: string;
    duration_minutes?: number;
    notes?: string;
  };
  if (!Number.isInteger(contact_id) || !title || !scheduled_at) {
    res.status(400).json({ error: 'contact_id, title y scheduled_at son requeridos' });
    return;
  }
  if (!isValidDate(scheduled_at)) {
    res.status(400).json({ error: 'scheduled_at invalido' });
    return;
  }
  const appt = await createAppointment({
    contactId: contact_id as number,
    opportunityId: opportunity_id || null,
    title,
    scheduledAt: scheduled_at,
    durationMinutes: duration_minutes,
    notes,
    createdBy: 'humano',
  });
  res.status(201).json(appt);
});

apiRouter.patch('/appointments/:id', async (req: Request, res: Response) => {
  const id = idParam(req, res);
  if (id === null) return;
  const { status, scheduled_at, title, notes } = req.body as {
    status?: string;
    scheduled_at?: string;
    title?: string;
    notes?: string;
  };
  if (status && !['agendada', 'completada', 'cancelada'].includes(status)) {
    res.status(400).json({ error: 'Estado invalido' });
    return;
  }
  if (scheduled_at && !isValidDate(scheduled_at)) {
    res.status(400).json({ error: 'scheduled_at invalido' });
    return;
  }
  const { rows: existing } = await pool.query('SELECT * FROM appointments WHERE id = $1', [id]);
  if (existing.length === 0) {
    res.status(404).json({ error: 'Cita no encontrada' });
    return;
  }
  await pool.query(
    `UPDATE appointments SET
       status = COALESCE($1, status),
       scheduled_at = COALESCE($2::timestamptz, scheduled_at),
       title = COALESCE($3, title),
       notes = COALESCE($4, notes)
     WHERE id = $5`,
    [status || null, scheduled_at || null, title || null, notes || null, id]
  );
  const { rows } = await pool.query(
    `SELECT a.*, c.name AS contact_name, c.wa_id FROM appointments a
     JOIN contacts c ON c.id = a.contact_id WHERE a.id = $1`,
    [id]
  );
  emit('appointment:update', rows[0]);
  await logEvent('calendar', 'ok', `Cita #${id} actualizada${status ? ` (${status})` : ''}`);
  res.json(rows[0]);
});

apiRouter.delete('/appointments/:id', async (req: Request, res: Response) => {
  const id = idParam(req, res);
  if (id === null) return;
  await pool.query('DELETE FROM appointments WHERE id = $1', [id]);
  emit('appointment:delete', { id });
  await logEvent('calendar', 'ok', `Cita #${id} eliminada`);
  res.json({ ok: true });
});

// ---- Stock (servicios, productos y combos; el bot solo lo lee) ----
function validPrice(price: unknown): boolean {
  return price === null || price === undefined || (typeof price === 'number' && price >= 0 && Number.isFinite(price));
}

apiRouter.get('/stock', async (_req: Request, res: Response) => {
  const { rows: items } = await pool.query('SELECT * FROM stock_items ORDER BY kind, name');
  const { rows: combos } = await pool.query('SELECT * FROM combos ORDER BY name');
  const { rows: comboItems } = await pool.query(
    `SELECT ci.combo_id, ci.item_id, ci.quantity, si.name, si.kind
     FROM combo_items ci JOIN stock_items si ON si.id = ci.item_id`
  );
  const withItems = combos.map((c) => ({
    ...c,
    items: comboItems.filter((ci) => ci.combo_id === c.id),
  }));
  res.json({ items, combos: withItems });
});

apiRouter.post('/stock/items', async (req: Request, res: Response) => {
  const { kind, name, description, price, stock_qty, discount, active } = req.body as Record<string, unknown>;
  if (kind !== 'servicio' && kind !== 'producto') {
    res.status(400).json({ error: 'kind debe ser servicio o producto' });
    return;
  }
  if (!name || typeof name !== 'string') {
    res.status(400).json({ error: 'name requerido' });
    return;
  }
  if (!validPrice(price)) {
    res.status(400).json({ error: 'price invalido' });
    return;
  }
  if (stock_qty !== null && stock_qty !== undefined && !Number.isInteger(stock_qty)) {
    res.status(400).json({ error: 'stock_qty debe ser entero' });
    return;
  }
  const { rows } = await pool.query(
    `INSERT INTO stock_items (kind, name, description, price, stock_qty, discount, active)
     VALUES ($1, $2, $3, $4, $5, $6, COALESCE($7, true)) RETURNING *`,
    [kind, name, description || '', price ?? null, kind === 'producto' ? stock_qty ?? 0 : null, discount || '', active]
  );
  emit('stock:update', {});
  await logEvent('stock', 'ok', `${kind === 'servicio' ? 'Servicio' : 'Producto'} creado: "${name}"`);
  res.status(201).json(rows[0]);
});

apiRouter.patch('/stock/items/:id', async (req: Request, res: Response) => {
  const id = idParam(req, res);
  if (id === null) return;
  const { name, description, price, stock_qty, discount, active } = req.body as Record<string, unknown>;
  if (price !== undefined && !validPrice(price)) {
    res.status(400).json({ error: 'price invalido' });
    return;
  }
  if (stock_qty !== undefined && stock_qty !== null && !Number.isInteger(stock_qty)) {
    res.status(400).json({ error: 'stock_qty debe ser entero' });
    return;
  }
  const { rows: existing } = await pool.query('SELECT id FROM stock_items WHERE id = $1', [id]);
  if (existing.length === 0) {
    res.status(404).json({ error: 'Item no encontrado' });
    return;
  }
  await pool.query(
    `UPDATE stock_items SET
       name = COALESCE($1, name),
       description = COALESCE($2, description),
       price = CASE WHEN $7 THEN $3 ELSE price END,
       stock_qty = CASE WHEN $8 THEN $4 ELSE stock_qty END,
       discount = COALESCE($5, discount),
       active = COALESCE($6, active),
       updated_at = now()
     WHERE id = $9`,
    [
      typeof name === 'string' ? name : null,
      typeof description === 'string' ? description : null,
      price ?? null,
      stock_qty ?? null,
      typeof discount === 'string' ? discount : null,
      typeof active === 'boolean' ? active : null,
      price !== undefined,
      stock_qty !== undefined,
      id,
    ]
  );
  const { rows } = await pool.query('SELECT * FROM stock_items WHERE id = $1', [id]);
  emit('stock:update', {});
  await logEvent('stock', 'ok', `Item de stock #${id} actualizado`);
  res.json(rows[0]);
});

apiRouter.delete('/stock/items/:id', async (req: Request, res: Response) => {
  const id = idParam(req, res);
  if (id === null) return;
  await pool.query('DELETE FROM stock_items WHERE id = $1', [id]);
  emit('stock:update', {});
  await logEvent('stock', 'ok', `Item de stock #${id} eliminado`);
  res.json({ ok: true });
});

apiRouter.post('/stock/combos', async (req: Request, res: Response) => {
  const { name, description, price, limited_time, expires_at, active, items } = req.body as {
    name?: string;
    description?: string;
    price?: number;
    limited_time?: boolean;
    expires_at?: string | null;
    active?: boolean;
    items?: { item_id: number; quantity: number }[];
  };
  if (!name || typeof name !== 'string') {
    res.status(400).json({ error: 'name requerido' });
    return;
  }
  if (!validPrice(price)) {
    res.status(400).json({ error: 'price invalido' });
    return;
  }
  if (limited_time && (!expires_at || !isValidDate(expires_at))) {
    res.status(400).json({ error: 'Un combo por tiempo limitado requiere expires_at valido' });
    return;
  }
  if (!Array.isArray(items) || items.length === 0 || items.some((i) => !Number.isInteger(i.item_id))) {
    res.status(400).json({ error: 'El combo debe incluir al menos un producto o servicio' });
    return;
  }
  const { rows } = await pool.query(
    `INSERT INTO combos (name, description, price, limited_time, expires_at, active)
     VALUES ($1, $2, $3, COALESCE($4, false), $5, COALESCE($6, true)) RETURNING id`,
    [name, description || '', price ?? null, limited_time, limited_time ? expires_at : null, active]
  );
  const comboId = rows[0].id;
  for (const it of items) {
    await pool.query(
      `INSERT INTO combo_items (combo_id, item_id, quantity) VALUES ($1, $2, $3)
       ON CONFLICT (combo_id, item_id) DO UPDATE SET quantity = EXCLUDED.quantity`,
      [comboId, it.item_id, Number.isInteger(it.quantity) && it.quantity > 0 ? it.quantity : 1]
    );
  }
  emit('stock:update', {});
  await logEvent('stock', 'ok', `Combo creado: "${name}" (${items.length} items)`);
  res.status(201).json({ id: comboId });
});

apiRouter.patch('/stock/combos/:id', async (req: Request, res: Response) => {
  const id = idParam(req, res);
  if (id === null) return;
  const { name, description, price, limited_time, expires_at, active, items } = req.body as {
    name?: string;
    description?: string;
    price?: number;
    limited_time?: boolean;
    expires_at?: string | null;
    active?: boolean;
    items?: { item_id: number; quantity: number }[];
  };
  if (price !== undefined && !validPrice(price)) {
    res.status(400).json({ error: 'price invalido' });
    return;
  }
  if (expires_at && !isValidDate(expires_at)) {
    res.status(400).json({ error: 'expires_at invalido' });
    return;
  }
  const { rows: existing } = await pool.query('SELECT id FROM combos WHERE id = $1', [id]);
  if (existing.length === 0) {
    res.status(404).json({ error: 'Combo no encontrado' });
    return;
  }
  await pool.query(
    `UPDATE combos SET
       name = COALESCE($1, name),
       description = COALESCE($2, description),
       price = CASE WHEN $7 THEN $3 ELSE price END,
       limited_time = COALESCE($4, limited_time),
       expires_at = CASE WHEN $8 THEN $5::timestamptz ELSE expires_at END,
       active = COALESCE($6, active),
       updated_at = now()
     WHERE id = $9`,
    [
      typeof name === 'string' ? name : null,
      typeof description === 'string' ? description : null,
      price ?? null,
      typeof limited_time === 'boolean' ? limited_time : null,
      expires_at ?? null,
      typeof active === 'boolean' ? active : null,
      price !== undefined,
      expires_at !== undefined,
      id,
    ]
  );
  if (Array.isArray(items)) {
    await pool.query('DELETE FROM combo_items WHERE combo_id = $1', [id]);
    for (const it of items) {
      if (!Number.isInteger(it.item_id)) continue;
      await pool.query(
        `INSERT INTO combo_items (combo_id, item_id, quantity) VALUES ($1, $2, $3)
         ON CONFLICT (combo_id, item_id) DO UPDATE SET quantity = EXCLUDED.quantity`,
        [id, it.item_id, Number.isInteger(it.quantity) && it.quantity > 0 ? it.quantity : 1]
      );
    }
  }
  emit('stock:update', {});
  await logEvent('stock', 'ok', `Combo #${id} actualizado`);
  res.json({ ok: true });
});

apiRouter.delete('/stock/combos/:id', async (req: Request, res: Response) => {
  const id = idParam(req, res);
  if (id === null) return;
  await pool.query('DELETE FROM combos WHERE id = $1', [id]);
  emit('stock:update', {});
  await logEvent('stock', 'ok', `Combo #${id} eliminado`);
  res.json({ ok: true });
});

// ---- Proveedores de IA (solo admin) ----
const USAGE_LABELS: Record<AiUsage, string> = { chat: 'Chat', whisper: 'Transcripción', guard: 'Filtro de seguridad' };

apiRouter.get('/ai-providers', async (_req: Request, res: Response) => {
  res.json(await listProviders());
});

apiRouter.post('/ai-providers', async (req: Request, res: Response) => {
  const { name, base_url, api_key } = req.body as { name?: string; base_url?: string; api_key?: string };
  if (!name || typeof name !== 'string' || !name.trim() || name.length > 60) {
    res.status(400).json({ error: 'name requerido (1 a 60 caracteres)' });
    return;
  }
  if (!base_url || typeof base_url !== 'string' || !/^https?:\/\//i.test(base_url.trim())) {
    res.status(400).json({ error: 'base_url debe ser una URL http(s) válida (ej: https://api.groq.com/openai/v1)' });
    return;
  }
  if (!api_key || typeof api_key !== 'string' || !api_key.trim()) {
    res.status(400).json({ error: 'api_key requerida' });
    return;
  }
  const provider = await createProvider(name, base_url, api_key.trim());
  await logEvent('web_api', 'ok', `Proveedor de IA creado: "${provider.name}"`);
  res.status(201).json(provider);
});

apiRouter.patch('/ai-providers/:id', async (req: Request, res: Response) => {
  const id = idParam(req, res);
  if (id === null) return;
  const { name, base_url, api_key } = req.body as { name?: string; base_url?: string; api_key?: string };
  if (base_url !== undefined && !/^https?:\/\//i.test(String(base_url).trim())) {
    res.status(400).json({ error: 'base_url debe ser una URL http(s) válida' });
    return;
  }
  const updated = await updateProvider(id, {
    name: typeof name === 'string' ? name : undefined,
    base_url: typeof base_url === 'string' ? base_url : undefined,
    api_key: typeof api_key === 'string' ? api_key.trim() : undefined,
  });
  if (!updated) {
    res.status(404).json({ error: 'Proveedor no encontrado' });
    return;
  }
  await logEvent('web_api', 'ok', `Proveedor de IA #${id} actualizado`);
  res.json(updated);
});

apiRouter.delete('/ai-providers/:id', async (req: Request, res: Response) => {
  const id = idParam(req, res);
  if (id === null) return;
  // Se bloquea el borrado si algun uso depende del proveedor, para no romper el bot.
  const inUse = usagesUsingProvider(id);
  if (inUse.length > 0) {
    res.status(409).json({
      error: `No se puede eliminar: está en uso para ${inUse.map((u) => USAGE_LABELS[u]).join(', ')}. Reasigná esos usos a otro proveedor primero.`,
    });
    return;
  }
  await deleteProvider(id);
  await logEvent('web_api', 'ok', `Proveedor de IA #${id} eliminado`);
  res.json({ ok: true });
});

// ---- Asignaciones de modelos (que proveedor+modelo por cada uso) ----
apiRouter.get('/ai-assignments', async (_req: Request, res: Response) => {
  res.json(await getAssignments());
});

apiRouter.put('/ai-assignments', async (req: Request, res: Response) => {
  const body = req.body as Partial<Assignments>;
  const next: Assignments = {
    chat: { providerId: null, model: '' },
    whisper: { providerId: null, model: '' },
    guard: { providerId: null, model: '' },
  };
  for (const u of ['chat', 'whisper', 'guard'] as AiUsage[]) {
    const a = body[u];
    if (!a) continue;
    const pid = a.providerId;
    if (pid !== null && pid !== undefined) {
      if (!Number.isInteger(pid) || !providerExists(pid)) {
        res.status(400).json({ error: `Proveedor inválido para ${USAGE_LABELS[u]}` });
        return;
      }
      next[u].providerId = pid;
    }
    next[u].model = typeof a.model === 'string' ? a.model.trim().slice(0, 120) : '';
  }
  await saveAssignments(next);
  emit('settings:update', {});
  await logEvent('web_api', 'ok', 'Asignación de modelos de IA actualizada');
  res.json(await getAssignments());
});

// ---- Tokens de la API publica (solo admin) ----
apiRouter.get('/tokens', async (_req: Request, res: Response) => {
  res.json(await listTokens());
});

apiRouter.post('/tokens', async (req: Request, res: Response) => {
  const { name, permissions } = req.body as { name?: string; permissions?: unknown };
  if (!name || typeof name !== 'string' || !name.trim() || name.length > 80) {
    res.status(400).json({ error: 'name requerido (1 a 80 caracteres)' });
    return;
  }
  const perms = sanitizePermissions(permissions);
  const { token, row } = await createToken(name.trim(), perms);
  await logEvent('web_api', 'ok', `Token de API creado: "${row.name}" (${row.token_prefix}…)`);
  // El token en claro se devuelve UNA sola vez; en adelante solo existe su hash.
  res.status(201).json({ token, row });
});

apiRouter.delete('/tokens/:id', async (req: Request, res: Response) => {
  const id = idParam(req, res);
  if (id === null) return;
  const ok = await deleteToken(id);
  if (!ok) {
    res.status(404).json({ error: 'Token no encontrado' });
    return;
  }
  await logEvent('web_api', 'ok', `Token de API #${id} eliminado (deja de funcionar de inmediato)`);
  res.json({ ok: true });
});

// ---- Eventos (dashboard de monitoreo) ----
apiRouter.get('/events', async (req: Request, res: Response) => {
  const limit = Math.max(1, Math.min(Number(req.query.limit) || 100, 500));
  const { rows } = await pool.query(
    'SELECT * FROM module_events ORDER BY created_at DESC LIMIT $1',
    [limit]
  );
  res.json(rows);
});

import fs from 'fs';
import { pool } from './db';

// Claves editables desde la seccion Ajustes del CRM.
// Cada una se persiste en la tabla settings y ademas se reescribe en el .env.
export const EDITABLE_KEYS: Record<string, string> = {
  system_prompt: 'SYSTEM_PROMPT',
  modules_config: 'MODULES_CONFIG',
  // Canales de mensajeria: on/off por canal. Vive solo en la DB (como modules_config).
  channels_config: 'CHANNELS_CONFIG',
  groq_api_key: 'GROQ_API_KEY',
  groq_chat_model: 'GROQ_CHAT_MODEL',
  groq_whisper_model: 'GROQ_WHISPER_MODEL',
  groq_guard_model: 'GROQ_GUARD_MODEL',
  whatsapp_phone_number_id: 'WHATSAPP_PHONE_NUMBER_ID',
  whatsapp_business_account_id: 'WHATSAPP_BUSINESS_ACCOUNT_ID',
  whatsapp_app_id: 'WHATSAPP_APP_ID',
  whatsapp_app_secret: 'WHATSAPP_APP_SECRET',
  whatsapp_access_token: 'WHATSAPP_ACCESS_TOKEN',
  whatsapp_webhook_verify_token: 'WHATSAPP_WEBHOOK_VERIFY_TOKEN',
  // Bot de Telegram (alternativa gratuita a la API de WhatsApp).
  telegram_bot_token: 'TELEGRAM_BOT_TOKEN',
};

// Claves que viven solo en la DB y se guardan tal cual (texto o JSON multilinea):
// no se escriben al .env ni se les quitan saltos de linea al guardar.
const DB_ONLY_KEYS = new Set(['system_prompt', 'modules_config', 'channels_config']);

export const DEFAULT_SYSTEM_PROMPT = `Eres el asistente comercial de Sanvar Devs, una empresa de servicios tecnologicos.

Tu mision: atender por WhatsApp a potenciales clientes, entender que necesitan y ofrecerles los servicios de la empresa. Responde siempre en espanol, de forma amable, profesional y breve (mensajes cortos, estilo chat de WhatsApp, sin parrafos largos).

CATALOGO DE SERVICIOS:
- Desarrollo de aplicaciones web y moviles a medida
- Automatizaciones e integraciones con IA (chatbots, agentes, flujos)
- Paginas web corporativas y tiendas en linea
- Consultoria tecnologica y transformacion digital
- Soporte y mantenimiento de sistemas

REGLAS:
1. Saluda cordialmente la primera vez y pregunta en que puedes ayudar.
2. Haz preguntas para entender la necesidad del cliente antes de ofrecer un servicio.
3. Cuando detectes la necesidad, explica brevemente como la empresa puede ayudar.
4. Si el cliente quiere hablar con una persona, dile que un asesor humano le respondera pronto por este mismo chat.
5. Nunca inventes precios exactos; di que un asesor le preparara una cotizacion.
6. No hables de temas ajenos a los servicios de la empresa; redirige la conversacion con amabilidad.

REGLA PARA EL CHAT WEB:
Si la conversacion llega por el chat web del sitio (no WhatsApp), pide amablemente en los primeros mensajes los datos de contacto del cliente: su nombre y un telefono o correo electronico, explicando que es para poder darle seguimiento. Cuando te los de, guardalos de inmediato con la herramienta actualizar_datos_cliente. Si sus datos ya aparecen registrados en su informacion interna, no se los pidas de nuevo. No insistas mas de dos veces ni condiciones la ayuda a que los entregue.`;

const cache = new Map<string, string>();

export async function getSetting(key: string): Promise<string> {
  if (cache.has(key)) return cache.get(key) as string;
  const { rows } = await pool.query('SELECT value FROM settings WHERE key = $1', [key]);
  let value = rows.length > 0 ? (rows[0].value as string) : '';
  if (!value) {
    const envName = EDITABLE_KEYS[key];
    value = (envName && process.env[envName]) || '';
  }
  if (!value && key === 'system_prompt') value = DEFAULT_SYSTEM_PROMPT;
  if (!value && key === 'modules_config') value = JSON.stringify(DEFAULT_MODULES_CONFIG);
  if (!value && key === 'channels_config') value = JSON.stringify(DEFAULT_CHANNELS_CONFIG);
  cache.set(key, value);
  return value;
}

// ---- Canales de mensajeria (WhatsApp / Web / Telegram) ----
// Un canal apagado no recibe ni envia mensajes por su API. Sirve, por ejemplo,
// para apagar WhatsApp (cuyos mensajes por API tienen costo) y dejar solo
// Telegram, que es gratuito.
export interface ChannelConf {
  enabled: boolean;
}

export type ChannelId = 'whatsapp' | 'web' | 'telegram';

export const DEFAULT_CHANNELS_CONFIG: Record<ChannelId, ChannelConf> = {
  whatsapp: { enabled: true },
  web: { enabled: true },
  telegram: { enabled: true },
};

export async function getChannelsConfig(): Promise<Record<string, ChannelConf>> {
  const raw = await getSetting('channels_config');
  try {
    const parsed = JSON.parse(raw) as Record<string, ChannelConf>;
    const merged: Record<string, ChannelConf> = {};
    for (const [id, def] of Object.entries(DEFAULT_CHANNELS_CONFIG)) {
      merged[id] = { ...def, ...(parsed[id] || {}) };
    }
    return merged;
  } catch {
    return { ...DEFAULT_CHANNELS_CONFIG };
  }
}

// Un canal se considera activo salvo que este explicitamente apagado.
export async function isChannelEnabled(channel: string): Promise<boolean> {
  const conf = await getChannelsConfig();
  return conf[channel]?.enabled !== false;
}

// ---- Configuracion de modulos ----
// enabled: si el modulo aparece en el CRM.
// bot: permiso del bot sobre el modulo ('none' | 'read' | 'read_write').
//      Solo aplica a los modulos que el bot puede usar.
export interface ModuleConf {
  enabled: boolean;
  bot?: 'none' | 'read' | 'read_write';
}

export const DEFAULT_MODULES_CONFIG: Record<string, ModuleConf> = {
  // El bot siempre tiene lectura/escritura sobre el kanban: crear oportunidades
  // y actualizarlas es parte del nucleo del flujo de mensajes (no configurable).
  kanban: { enabled: true, bot: 'read_write' },
  conversations: { enabled: true },
  contacts: { enabled: true, bot: 'read_write' },
  calendar: { enabled: true, bot: 'read_write' },
  projects: { enabled: true, bot: 'read' },
  stock: { enabled: true, bot: 'read' },
  dashboard: { enabled: true },
};

export async function getModulesConfig(): Promise<Record<string, ModuleConf>> {
  const raw = await getSetting('modules_config');
  try {
    const parsed = JSON.parse(raw) as Record<string, ModuleConf>;
    const merged: Record<string, ModuleConf> = {};
    for (const [id, def] of Object.entries(DEFAULT_MODULES_CONFIG)) {
      merged[id] = { ...def, ...(parsed[id] || {}) };
    }
    return merged;
  } catch {
    return DEFAULT_MODULES_CONFIG;
  }
}

// Permiso efectivo del bot: un modulo desactivado equivale a 'none'.
export function botPermission(conf: Record<string, ModuleConf>, moduleId: string): 'none' | 'read' | 'read_write' {
  const m = conf[moduleId];
  if (!m || !m.enabled) return 'none';
  return m.bot || 'none';
}

export async function getAllSettings(): Promise<Record<string, string>> {
  const out: Record<string, string> = {};
  for (const key of Object.keys(EDITABLE_KEYS)) {
    out[key] = await getSetting(key);
  }
  return out;
}

export async function saveSettings(values: Record<string, string>): Promise<void> {
  const sanitized: Record<string, string> = {};
  for (const [key, rawValue] of Object.entries(values)) {
    if (!(key in EDITABLE_KEYS)) continue;
    if (typeof rawValue !== 'string') continue;
    // El system prompt y las configs de modulos/canales viven solo en la DB; el
    // resto son credenciales de una linea: se eliminan CR/LF para impedir que un
    // valor inyecte lineas adicionales (variables arbitrarias) en el .env.
    const value = DB_ONLY_KEYS.has(key) ? rawValue : rawValue.replace(/[\r\n]/g, '').trim();
    await pool.query(
      `INSERT INTO settings (key, value) VALUES ($1, $2)
       ON CONFLICT (key) DO UPDATE SET value = EXCLUDED.value`,
      [key, value]
    );
    cache.set(key, value);
    sanitized[key] = value;
  }
  rewriteEnvFile(sanitized);
}

// Reescribe/agrega las variables correspondientes en el archivo .env montado.
function rewriteEnvFile(values: Record<string, string>): void {
  const envPath = process.env.ENV_FILE_PATH || '.env';
  let content = '';
  try {
    content = fs.readFileSync(envPath, 'utf8');
  } catch {
    console.warn(`No se pudo leer ${envPath}; se omite la actualizacion del .env`);
    return;
  }
  for (const [key, value] of Object.entries(values)) {
    const envName = EDITABLE_KEYS[key];
    if (!envName) continue;
    // Claves que viven solo en la base de datos, no en el .env.
    if (DB_ONLY_KEYS.has(key)) continue;
    const line = `${envName}=${value}`;
    const regex = new RegExp(`^${envName}=.*$`, 'm');
    if (regex.test(content)) {
      // Funcion como reemplazo: evita que valores con $&, $', $1... se
      // interpreten como patrones especiales de String.replace.
      content = content.replace(regex, () => line);
    } else {
      content = content.trimEnd() + `\n${line}\n`;
    }
  }
  try {
    fs.writeFileSync(envPath, content, 'utf8');
  } catch {
    console.warn(`No se pudo escribir ${envPath}`);
  }
}

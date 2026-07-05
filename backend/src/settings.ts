import fs from 'fs';
import { pool } from './db';

// Claves editables desde la seccion Ajustes del CRM.
// Cada una se persiste en la tabla settings y ademas se reescribe en el .env.
export const EDITABLE_KEYS: Record<string, string> = {
  system_prompt: 'SYSTEM_PROMPT',
  groq_api_key: 'GROQ_API_KEY',
  groq_chat_model: 'GROQ_CHAT_MODEL',
  groq_whisper_model: 'GROQ_WHISPER_MODEL',
  whatsapp_phone_number_id: 'WHATSAPP_PHONE_NUMBER_ID',
  whatsapp_business_account_id: 'WHATSAPP_BUSINESS_ACCOUNT_ID',
  whatsapp_app_id: 'WHATSAPP_APP_ID',
  whatsapp_app_secret: 'WHATSAPP_APP_SECRET',
  whatsapp_access_token: 'WHATSAPP_ACCESS_TOKEN',
  whatsapp_webhook_verify_token: 'WHATSAPP_WEBHOOK_VERIFY_TOKEN',
};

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
6. No hables de temas ajenos a los servicios de la empresa; redirige la conversacion con amabilidad.`;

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
  cache.set(key, value);
  return value;
}

export async function getAllSettings(): Promise<Record<string, string>> {
  const out: Record<string, string> = {};
  for (const key of Object.keys(EDITABLE_KEYS)) {
    out[key] = await getSetting(key);
  }
  return out;
}

export async function saveSettings(values: Record<string, string>): Promise<void> {
  for (const [key, value] of Object.entries(values)) {
    if (!(key in EDITABLE_KEYS)) continue;
    await pool.query(
      `INSERT INTO settings (key, value) VALUES ($1, $2)
       ON CONFLICT (key) DO UPDATE SET value = EXCLUDED.value`,
      [key, value]
    );
    cache.set(key, value);
  }
  rewriteEnvFile(values);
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
    // El system prompt es multilinea: no se guarda en .env, solo en la base de datos.
    if (key === 'system_prompt') continue;
    const line = `${envName}=${value}`;
    const regex = new RegExp(`^${envName}=.*$`, 'm');
    if (regex.test(content)) {
      content = content.replace(regex, line);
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

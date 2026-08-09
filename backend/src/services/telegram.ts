import { getSetting } from '../settings';

// ============================================================================
// Transporte del canal Telegram (Bot API). Es SOLO transporte: enviar texto,
// descargar notas de voz y traer updates por long-polling. La logica de
// conversacion (upsert de contacto, IA, debounce, guardado) vive en
// conversation.ts, igual que para WhatsApp.
//
// Se usa long-polling (getUpdates) en vez de webhook: no requiere URL publica
// ni configuracion en ningun panel externo, funciona igual en local y en VPS,
// y evita el tipo de problema de enrutado que sufre el webhook de Meta.
// ============================================================================

const apiBase = (token: string): string => `https://api.telegram.org/bot${token}`;
const fileBase = (token: string): string => `https://api.telegram.org/file/bot${token}`;

export async function getTelegramToken(): Promise<string> {
  return (await getSetting('telegram_bot_token')) || '';
}

interface TgResponse<T> {
  ok: boolean;
  result?: T;
  description?: string;
}

// Envia un mensaje de texto. Acepta el chat_id crudo o el identificador
// interno del contacto ("tg:<chat_id>"), del que se quita el prefijo.
export async function sendTelegramText(chatIdOrWaId: string | number, body: string): Promise<string | null> {
  const token = await getTelegramToken();
  if (!token) throw new Error('Token de Telegram no configurado');
  const chatId = String(chatIdOrWaId).replace(/^tg:/, '');

  const res = await fetch(`${apiBase(token)}/sendMessage`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ chat_id: chatId, text: body, disable_web_page_preview: true }),
  });
  const data = (await res.json().catch(() => ({}))) as TgResponse<{ message_id: number }>;
  if (!res.ok || !data.ok) {
    throw new Error(`Telegram send error ${res.status}: ${(data.description || '').slice(0, 200)}`);
  }
  // Id compuesto (chat + message) para deduplicar igual que el wa_message_id de Meta.
  return data.result ? `tg:${chatId}:${data.result.message_id}` : null;
}

// Descarga un archivo (nota de voz) por su file_id. Telegram entrega las notas
// de voz en OGG/Opus, compatible con la transcripcion de Whisper.
export async function downloadTelegramFile(fileId: string): Promise<{ buffer: Buffer; mimeType: string }> {
  const token = await getTelegramToken();
  if (!token) throw new Error('Token de Telegram no configurado');

  const metaRes = await fetch(`${apiBase(token)}/getFile?file_id=${encodeURIComponent(fileId)}`);
  const meta = (await metaRes.json().catch(() => ({}))) as TgResponse<{ file_path?: string }>;
  if (!meta.ok || !meta.result?.file_path) {
    throw new Error(`Telegram getFile error: ${(meta.description || '').slice(0, 200)}`);
  }
  const fileRes = await fetch(`${fileBase(token)}/${meta.result.file_path}`);
  if (!fileRes.ok) throw new Error(`Error descargando archivo de Telegram ${fileRes.status}`);
  const buffer = Buffer.from(await fileRes.arrayBuffer());
  return { buffer, mimeType: 'audio/ogg' };
}

export interface TelegramUpdate {
  update_id: number;
  message?: {
    message_id: number;
    from?: { id: number; is_bot?: boolean; first_name?: string; last_name?: string; username?: string };
    chat: { id: number; type: string };
    text?: string;
    voice?: { file_id: string; mime_type?: string };
    audio?: { file_id: string; mime_type?: string };
  };
}

// Long-polling: la peticion queda abierta hasta timeoutSec o hasta que llegue
// un update. El AbortController corta si la red se cuelga mas alla del timeout.
export async function getTelegramUpdates(
  token: string,
  offset: number,
  timeoutSec: number
): Promise<TelegramUpdate[]> {
  const controller = new AbortController();
  const abort = setTimeout(() => controller.abort(), (timeoutSec + 10) * 1000);
  try {
    const res = await fetch(`${apiBase(token)}/getUpdates`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ offset, timeout: timeoutSec, allowed_updates: ['message'] }),
      signal: controller.signal,
    });
    const data = (await res.json().catch(() => ({}))) as TgResponse<TelegramUpdate[]>;
    if (!data.ok) throw new Error(data.description || `getUpdates HTTP ${res.status}`);
    return data.result || [];
  } finally {
    clearTimeout(abort);
  }
}

// Asegura que el bot use long-polling: si quedara un webhook configurado,
// getUpdates devolveria 409. Es idempotente y barato.
export async function deleteTelegramWebhook(token: string): Promise<void> {
  try {
    await fetch(`${apiBase(token)}/deleteWebhook`, { method: 'POST' });
  } catch {
    /* si falla, getUpdates igual lo reportara */
  }
}

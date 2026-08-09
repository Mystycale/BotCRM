import { pool } from './db';
import { emit } from './sockets';

export type ModuleName =
  | 'webhook'
  | 'whatsapp_out'
  | 'telegram_in'
  | 'telegram_out'
  | 'llm'
  | 'whisper'
  | 'db'
  | 'summary'
  | 'pause'
  | 'calendar'
  | 'projects'
  | 'guard'
  | 'stock'
  | 'web_api';

export async function logEvent(
  module: ModuleName,
  status: 'ok' | 'error' | 'skip',
  detail = ''
): Promise<void> {
  try {
    await pool.query(
      'INSERT INTO module_events (module, status, detail) VALUES ($1, $2, $3)',
      [module, status, detail.slice(0, 500)]
    );
  } catch (e) {
    console.error('No se pudo guardar module_event:', e);
  }
  emit('module:event', { module, status, detail, ts: new Date().toISOString() });
}

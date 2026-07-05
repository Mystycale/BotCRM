import { Queue, Worker } from 'bullmq';
import { pool } from '../db';
import { emit } from '../sockets';
import { logEvent } from '../events';

export const RESUME_DELAY_MS = 2 * 60 * 1000; // 2 minutos sin escritura humana

const connection = {
  host: process.env.REDIS_HOST || 'redis',
  port: Number(process.env.REDIS_PORT || 6379),
  password: process.env.REDIS_PASSWORD || undefined,
  maxRetriesPerRequest: null as null,
};

const resumeQueue = new Queue('bot-resume', { connection });

export async function getBotStatus(contactId: number): Promise<{ is_paused: boolean; paused_reason: string | null }> {
  const { rows } = await pool.query('SELECT is_paused, paused_reason FROM bot_status WHERE contact_id = $1', [contactId]);
  if (rows.length === 0) return { is_paused: false, paused_reason: null };
  return rows[0];
}

async function setStatus(contactId: number, isPaused: boolean, reason: string | null): Promise<void> {
  await pool.query(
    `INSERT INTO bot_status (contact_id, is_paused, paused_reason)
     VALUES ($1, $2, $3)
     ON CONFLICT (contact_id) DO UPDATE SET is_paused = EXCLUDED.is_paused, paused_reason = EXCLUDED.paused_reason`,
    [contactId, isPaused, reason]
  );
  emit('bot:status', { contactId, is_paused: isPaused, paused_reason: reason });
}

// Pausa/reactivacion manual desde el CRM (toggle por contacto).
// Reactivar manualmente tambien perdona los strikes de seguridad.
export async function setManualPause(contactId: number, paused: boolean): Promise<void> {
  await setStatus(contactId, paused, paused ? 'manual' : null);
  if (!paused) {
    await pool.query('UPDATE bot_status SET injection_attempts = 0 WHERE contact_id = $1', [contactId]);
  }
  await logEvent('pause', 'ok', paused ? `Bot pausado manualmente (contacto ${contactId})` : `Bot reactivado manualmente (contacto ${contactId}); strikes de seguridad reiniciados`);
}

export const MAX_INJECTION_ATTEMPTS = 2;

// Registra un intento sospechoso (prompt injection / tema ajeno al negocio).
// Al llegar al maximo, el bot queda desactivado para ese contacto hasta
// reactivacion manual. Devuelve el estado resultante.
export async function registerSuspiciousAttempt(
  contactId: number
): Promise<{ attempts: number; blocked: boolean }> {
  const { rows } = await pool.query(
    `INSERT INTO bot_status (contact_id, injection_attempts)
     VALUES ($1, 1)
     ON CONFLICT (contact_id) DO UPDATE SET injection_attempts = bot_status.injection_attempts + 1
     RETURNING injection_attempts`,
    [contactId]
  );
  const attempts = rows[0].injection_attempts as number;
  if (attempts >= MAX_INJECTION_ATTEMPTS) {
    await pool.query(
      `UPDATE bot_status SET is_paused = true, paused_reason = 'seguridad' WHERE contact_id = $1`,
      [contactId]
    );
    emit('bot:status', { contactId, is_paused: true, paused_reason: 'seguridad' });
    return { attempts, blocked: true };
  }
  return { attempts, blocked: false };
}

// Cuando el admin escribe un mensaje manual: pausa automatica + timer de 2 min.
export async function onHumanMessage(contactId: number): Promise<void> {
  const current = await getBotStatus(contactId);
  // Si esta pausado manualmente, se respeta la pausa manual (no se auto-reactiva).
  if (current.is_paused && current.paused_reason === 'manual') {
    await pool.query('UPDATE bot_status SET last_human_message_at = now() WHERE contact_id = $1', [contactId]);
    return;
  }
  await pool.query(
    `INSERT INTO bot_status (contact_id, is_paused, paused_reason, last_human_message_at)
     VALUES ($1, true, 'humano_escribiendo', now())
     ON CONFLICT (contact_id) DO UPDATE
       SET is_paused = true, paused_reason = 'humano_escribiendo', last_human_message_at = now()`,
    [contactId]
  );
  emit('bot:status', { contactId, is_paused: true, paused_reason: 'humano_escribiendo' });
  await logEvent('pause', 'ok', `Bot pausado: humano escribiendo (contacto ${contactId})`);
  // Cada mensaje humano agenda un nuevo job; los jobs viejos se vuelven no-op
  // porque al ejecutarse comparan contra last_human_message_at.
  await resumeQueue.add(
    'resume',
    { contactId },
    { delay: RESUME_DELAY_MS, removeOnComplete: true, removeOnFail: true }
  );
}

export function startResumeWorker(): void {
  new Worker(
    'bot-resume',
    async (job) => {
      const { contactId } = job.data as { contactId: number };
      const { rows } = await pool.query(
        'SELECT is_paused, paused_reason, last_human_message_at FROM bot_status WHERE contact_id = $1',
        [contactId]
      );
      if (rows.length === 0) return;
      const st = rows[0];
      if (!st.is_paused || st.paused_reason !== 'humano_escribiendo') return;
      const last = st.last_human_message_at ? new Date(st.last_human_message_at).getTime() : 0;
      const elapsed = Date.now() - last;
      // Si el humano volvio a escribir despues de agendar este job, hay otro job mas nuevo: no-op.
      if (elapsed < RESUME_DELAY_MS - 1000) return;
      await setStatus(contactId, false, null);
      await logEvent('pause', 'ok', `Bot reactivado automaticamente tras 2 min (contacto ${contactId})`);
    },
    { connection }
  );
}

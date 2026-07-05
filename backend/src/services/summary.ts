import { pool } from '../db';
import { emit } from '../sockets';
import { logEvent } from '../events';
import { chatCompletion } from './groq';

// Regenera (async) el parrafo-resumen de la oportunidad a partir de la conversacion.
export async function regenerateSummary(opportunityId: number): Promise<void> {
  try {
    const { rows: msgs } = await pool.query(
      `SELECT sender, COALESCE(NULLIF(transcription, ''), content) AS text
       FROM messages WHERE opportunity_id = $1
       ORDER BY created_at DESC LIMIT 40`,
      [opportunityId]
    );
    if (msgs.length === 0) return;
    const transcript = msgs
      .reverse()
      .map((m: { sender: string; text: string }) => `${m.sender === 'cliente' ? 'Cliente' : m.sender === 'bot' ? 'Bot' : 'Asesor'}: ${m.text}`)
      .join('\n');

    const summary = await chatCompletion([
      {
        role: 'system',
        content:
          'Eres un analista de ventas. Resume en UN SOLO parrafo corto (maximo 60 palabras, en espanol) que necesita este cliente potencial y en que estado esta la conversacion. Responde solo con el parrafo, sin titulos ni comillas.',
      },
      { role: 'user', content: transcript },
    ]);

    await pool.query('UPDATE opportunities SET summary = $1 WHERE id = $2', [summary, opportunityId]);
    const { rows } = await pool.query(
      `SELECT o.*, c.wa_id, c.name AS contact_name FROM opportunities o
       JOIN contacts c ON c.id = o.contact_id WHERE o.id = $1`,
      [opportunityId]
    );
    if (rows.length > 0) emit('opportunity:update', rows[0]);
    await logEvent('summary', 'ok', `Resumen actualizado (oportunidad ${opportunityId})`);
  } catch (e) {
    await logEvent('summary', 'error', (e as Error).message);
  }
}

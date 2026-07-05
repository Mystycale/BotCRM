import { Router, Request, Response } from 'express';
import { pool } from '../db';
import { login, requireAuth } from '../auth';
import { getAllSettings, saveSettings, EDITABLE_KEYS } from '../settings';
import { sendText } from '../services/whatsapp';
import { setManualPause, onHumanMessage, getBotStatus } from '../services/pause';
import { createAppointment } from '../services/calendar';
import { regenerateSummary } from '../services/summary';
import { emit } from '../sockets';
import { logEvent } from '../events';

export const apiRouter = Router();

apiRouter.post('/auth/login', login);
apiRouter.use(requireAuth);

// ---- Tablero Kanban ----
apiRouter.get('/board', async (_req: Request, res: Response) => {
  const { rows } = await pool.query(
    `SELECT o.*, c.wa_id, c.name AS contact_name,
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
  if (!contact_id) {
    res.status(400).json({ error: 'contact_id requerido' });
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
  const id = Number(req.params.id);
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
  const id = Number(req.params.id);
  const { rows: opp } = await pool.query(
    `SELECT o.*, c.wa_id, c.name AS contact_name, COALESCE(b.is_paused,false) AS bot_paused, b.paused_reason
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
  const id = Number(req.params.id);
  const { text } = req.body as { text?: string };
  if (!text || !text.trim()) {
    res.status(400).json({ error: 'Texto requerido' });
    return;
  }
  const { rows } = await pool.query(
    `SELECT o.id, o.contact_id, c.wa_id FROM opportunities o JOIN contacts c ON c.id = o.contact_id WHERE o.id = $1`,
    [id]
  );
  if (rows.length === 0) {
    res.status(404).json({ error: 'Oportunidad no encontrada' });
    return;
  }
  const opp = rows[0];
  try {
    const waId = await sendText(opp.wa_id, text.trim());
    await logEvent('whatsapp_out', 'ok', `Mensaje manual enviado a ${opp.wa_id}`);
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
    await logEvent('whatsapp_out', 'error', (e as Error).message);
    res.status(502).json({ error: (e as Error).message });
  }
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
  const id = Number(req.params.id);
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

apiRouter.post('/contacts/:id/pause', async (req: Request, res: Response) => {
  const id = Number(req.params.id);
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
  await saveSettings(values);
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
  if (!contact_id || !name) {
    res.status(400).json({ error: 'contact_id y name son requeridos' });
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
  const id = Number(req.params.id);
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
  const id = Number(req.params.id);
  await pool.query('DELETE FROM projects WHERE id = $1', [id]);
  emit('project:delete', { id });
  await logEvent('projects', 'ok', `Proyecto #${id} eliminado`);
  res.json({ ok: true });
});

// ---- Calendario ----
apiRouter.get('/appointments', async (req: Request, res: Response) => {
  const { from, to } = req.query as { from?: string; to?: string };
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
  if (!contact_id || !title || !scheduled_at) {
    res.status(400).json({ error: 'contact_id, title y scheduled_at son requeridos' });
    return;
  }
  const appt = await createAppointment({
    contactId: contact_id,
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
  const id = Number(req.params.id);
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
  const id = Number(req.params.id);
  await pool.query('DELETE FROM appointments WHERE id = $1', [id]);
  emit('appointment:delete', { id });
  await logEvent('calendar', 'ok', `Cita #${id} eliminada`);
  res.json({ ok: true });
});

// ---- Eventos (dashboard de monitoreo) ----
apiRouter.get('/events', async (req: Request, res: Response) => {
  const limit = Math.min(Number(req.query.limit) || 100, 500);
  const { rows } = await pool.query(
    'SELECT * FROM module_events ORDER BY created_at DESC LIMIT $1',
    [limit]
  );
  res.json(rows);
});

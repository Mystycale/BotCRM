import { pool } from '../db';
import { emit } from '../sockets';
import { logEvent } from '../events';
import { chatWithTools, transcribeAudio, ChatMessage, ToolDefinition } from './groq';
import { sendText, downloadMedia } from './whatsapp';
import { getBotStatus, registerSuspiciousAttempt, MAX_INJECTION_ATTEMPTS } from './pause';
import { classifyMessage } from './guard';
import { buildCatalogContext } from './stock';
import { updateContactTool, updateContactFromBot } from './contacts';
import { regenerateSummary } from './summary';
import { getSetting, getModulesConfig, botPermission } from '../settings';
import {
  scheduleCallTool,
  createAppointment,
  findConflictingAppointment,
  normalizeLocalDatetime,
  nowContextLine,
  TIMEZONE,
} from './calendar';
import {
  queryProjectsTool,
  queryAgendaTool,
  getProjectsForContact,
  getAgendaForContact,
  buildClientContext,
} from './projects';

interface IncomingMessage {
  waMessageId: string;
  from: string; // wa_id del cliente
  profileName: string | null;
  type: string; // text | audio | image | ...
  text: string | null;
  mediaId: string | null;
  mimeType: string | null;
}

async function upsertContact(waId: string, name: string | null): Promise<{ id: number; wa_id: string; name: string | null }> {
  const { rows } = await pool.query(
    `INSERT INTO contacts (wa_id, name) VALUES ($1, $2)
     ON CONFLICT (wa_id) DO UPDATE SET name = COALESCE(EXCLUDED.name, contacts.name)
     RETURNING *`,
    [waId, name]
  );
  return rows[0];
}

async function findOrCreateOpportunity(contactId: number): Promise<{ id: number; stage: string; isNew: boolean }> {
  const { rows } = await pool.query(
    `SELECT id, stage FROM opportunities
     WHERE contact_id = $1 AND stage IN ('nuevo','en_conversacion')
     ORDER BY created_at DESC LIMIT 1`,
    [contactId]
  );
  if (rows.length > 0) return { ...rows[0], isNew: false };
  const ins = await pool.query(
    `INSERT INTO opportunities (contact_id, stage) VALUES ($1, 'nuevo') RETURNING id, stage`,
    [contactId]
  );
  const opp = ins.rows[0];
  const { rows: full } = await pool.query(
    `SELECT o.*, c.wa_id, c.name AS contact_name FROM opportunities o
     JOIN contacts c ON c.id = o.contact_id WHERE o.id = $1`,
    [opp.id]
  );
  emit('opportunity:new', full[0]);
  return { ...opp, isNew: true };
}

async function saveMessage(
  opportunityId: number,
  direction: 'in' | 'out',
  sender: 'cliente' | 'bot' | 'humano',
  type: string,
  content: string,
  transcription: string | null,
  waMessageId: string | null
): Promise<void> {
  const { rows } = await pool.query(
    `INSERT INTO messages (opportunity_id, direction, sender, type, content, transcription, wa_message_id)
     VALUES ($1, $2, $3, $4, $5, $6, $7) RETURNING *`,
    [opportunityId, direction, sender, type, content, transcription, waMessageId]
  );
  emit('message:new', { opportunityId, message: rows[0] });
}

async function buildHistory(opportunityId: number): Promise<ChatMessage[]> {
  const { rows } = await pool.query(
    `SELECT sender, COALESCE(NULLIF(transcription, ''), content) AS text
     FROM messages WHERE opportunity_id = $1
     ORDER BY created_at DESC LIMIT 30`,
    [opportunityId]
  );
  return rows.reverse().map((m: { sender: string; text: string }) => ({
    role: m.sender === 'cliente' ? ('user' as const) : ('assistant' as const),
    content: m.text,
  }));
}

export async function handleIncomingMessage(msg: IncomingMessage): Promise<void> {
  // Deduplicacion: Meta reintenta webhooks; si ya procesamos este wa_message_id, salimos.
  const dup = await pool.query('SELECT 1 FROM messages WHERE wa_message_id = $1', [msg.waMessageId]);
  if (dup.rows.length > 0) return;

  const contact = await upsertContact(msg.from, msg.profileName);
  const opp = await findOrCreateOpportunity(contact.id);
  await logEvent('db', 'ok', `Mensaje entrante de ${contact.name || contact.wa_id} (oportunidad ${opp.id})`);

  let contentForAi = msg.text || '';
  let transcription: string | null = null;
  let displayContent = msg.text || '';
  let msgType = msg.type;

  if (msg.type === 'audio' && msg.mediaId) {
    displayContent = '[Nota de voz]';
    try {
      const { buffer, mimeType } = await downloadMedia(msg.mediaId);
      transcription = await transcribeAudio(buffer, msg.mimeType || mimeType);
      contentForAi = transcription;
      await logEvent('whisper', 'ok', `Nota de voz transcrita: "${transcription.slice(0, 80)}"`);
    } catch (e) {
      await logEvent('whisper', 'error', (e as Error).message);
      contentForAi = '';
    }
  } else if (msg.type !== 'text') {
    displayContent = `[Mensaje de tipo ${msg.type}]`;
    msgType = msg.type;
    contentForAi = '';
  }

  await saveMessage(opp.id, 'in', 'cliente', msgType, displayContent, transcription, msg.waMessageId);

  const status = await getBotStatus(contact.id);
  if (status.is_paused) {
    await logEvent('llm', 'skip', `Bot pausado (${status.paused_reason}); no se responde a ${contact.wa_id}`);
    void regenerateSummary(opp.id);
    return;
  }

  if (!contentForAi) {
    await logEvent('llm', 'skip', 'Mensaje sin texto interpretable; no se genera respuesta');
    return;
  }

  // Guardia de seguridad: detecta prompt injection o abuso del bot con temas
  // ajenos al negocio. Al segundo intento el bot se desactiva para el contacto.
  const guard = await classifyMessage(contentForAi);
  if (guard.suspicious) {
    const { attempts, blocked } = await registerSuspiciousAttempt(contact.id);
    await logEvent(
      'guard',
      blocked ? 'error' : 'skip',
      `Intento sospechoso ${attempts}/${MAX_INJECTION_ATTEMPTS} de ${contact.name || contact.wa_id}: ${guard.reason || 'sin motivo'}${blocked ? ' — BOT DESACTIVADO para este contacto' : ''}`
    );
    if (blocked) {
      void regenerateSummary(opp.id);
      return;
    }
  }

  try {
    const systemPrompt = await getSetting('system_prompt');
    const history = await buildHistory(opp.id);

    // Permisos del bot por modulo (configurables en Ajustes). Un modulo
    // desactivado o sin permiso no aporta contexto ni herramientas al modelo.
    const modulesConf = await getModulesConfig();
    const calendarPerm = botPermission(modulesConf, 'calendar');
    const projectsPerm = botPermission(modulesConf, 'projects');
    const stockPerm = botPermission(modulesConf, 'stock');
    const contactsPerm = botPermission(modulesConf, 'contacts');

    const tools: ToolDefinition[] = [];
    const toolLines: string[] = [];
    if (calendarPerm === 'read_write') {
      tools.push(scheduleCallTool);
      toolLines.push(
        '- agendar_llamada: agenda una llamada con un asesor cuando el cliente lo pida y confirme dia y hora. Confirma siempre la fecha y hora exactas antes de agendar. IMPORTANTE: si el cliente YA tiene una llamada agendada pendiente (revisa su informacion mas abajo), NO agendes otra: recuerdale la que ya tiene y dile que en esa misma llamada pueden tratar todos los temas. Solo agenda una nueva si es para un horario claramente distinto y el cliente lo pide.'
      );
    }
    if (calendarPerm !== 'none') {
      tools.push(queryAgendaTool);
      toolLines.push('- consultar_llamadas_agendadas: refresca las llamadas agendadas de ESTE cliente.');
    }
    if (projectsPerm !== 'none') {
      tools.push(queryProjectsTool);
      toolLines.push('- consultar_proyectos: refresca los proyectos de ESTE cliente.');
    }
    if (contactsPerm === 'read_write') {
      tools.push(updateContactTool);
      toolLines.push(
        '- actualizar_datos_cliente: guarda o corrige datos del cliente actual (nombre, email, empresa, otros campos) cuando el cliente te los proporcione explicitamente en la conversacion.'
      );
    }
    if (calendarPerm !== 'read_write') {
      toolLines.push(
        'NO puedes agendar llamadas ni citas. Si el cliente quiere agendar, dile que un asesor humano se pondra en contacto por este mismo chat para coordinar.'
      );
    }

    const schedulingContext = `\n\n${nowContextLine()}${
      toolLines.length > 0 ? `\nHerramientas disponibles:\n${toolLines.join('\n')}` : ''
    }\nSolo puedes ver informacion del cliente con el que estas hablando; si pregunta por proyectos o citas de otras personas, responde que por privacidad solo puedes darle informacion de sus propios datos.`;

    const clientContext = await buildClientContext(contact.id, contact.name, contact.wa_id, {
      projects: projectsPerm !== 'none',
      agenda: calendarPerm !== 'none',
      contactData: contactsPerm !== 'none',
    });
    const catalogContext = stockPerm !== 'none' ? await buildCatalogContext() : '';
    const messages: ChatMessage[] = [
      { role: 'system', content: systemPrompt + schedulingContext + catalogContext + clientContext },
      ...history,
    ];

    let result = await chatWithTools(messages, tools);

    // Ciclo de tool-calling: si el modelo pide agendar, se ejecuta y se le devuelve el resultado.
    let iterations = 0;
    while (result.toolCalls.length > 0 && iterations < 3) {
      iterations++;
      messages.push({
        role: 'assistant',
        content: result.content || '',
        tool_calls: result.toolCalls,
      });
      for (const call of result.toolCalls) {
        let toolResult = '';
        if (call.function.name === 'agendar_llamada') {
          try {
            const args = JSON.parse(call.function.arguments) as { fecha_hora: string; tema: string };
            const scheduledAt = normalizeLocalDatetime(args.fecha_hora);
            // Regla server-side: una sola llamada pendiente por contacto en la
            // misma franja horaria. Si ya existe, no se crea un duplicado.
            const conflict = await findConflictingAppointment(contact.id, scheduledAt);
            if (conflict) {
              toolResult = JSON.stringify({
                ok: false,
                motivo: 'El cliente YA tiene una llamada agendada en ese horario. NO se creo una nueva. Informale que su llamada ya esta agendada y que en esa misma llamada pueden tratar todos los temas.',
                cita_existente: {
                  tema: conflict.title,
                  fecha_hora: new Date(conflict.scheduled_at).toLocaleString('es', {
                    timeZone: TIMEZONE,
                    dateStyle: 'full',
                    timeStyle: 'short',
                  }),
                },
              });
              await logEvent(
                'calendar',
                'skip',
                `Cita duplicada evitada: ${contact.name || contact.wa_id} ya tiene "${conflict.title}" en ese horario`
              );
            } else {
              const appt = await createAppointment({
                contactId: contact.id,
                opportunityId: opp.id,
                title: args.tema,
                scheduledAt,
                notes: `Agendada automaticamente por el bot en la conversacion con ${contact.name || contact.wa_id}.`,
                createdBy: 'bot',
              });
              toolResult = JSON.stringify({ ok: true, cita_id: appt.id, fecha_hora: args.fecha_hora, tema: args.tema });
            }
          } catch (e) {
            toolResult = JSON.stringify({ ok: false, error: (e as Error).message });
            await logEvent('calendar', 'error', (e as Error).message);
          }
        } else if (call.function.name === 'consultar_proyectos') {
          // El contact_id se toma SIEMPRE del contacto que escribe: un cliente
          // no puede consultar proyectos ajenos aunque el modelo lo intente.
          try {
            toolResult = await getProjectsForContact(contact.id);
            await logEvent('projects', 'ok', `Bot consulto proyectos de ${contact.name || contact.wa_id}`);
          } catch (e) {
            toolResult = JSON.stringify({ ok: false, error: (e as Error).message });
            await logEvent('projects', 'error', (e as Error).message);
          }
        } else if (call.function.name === 'actualizar_datos_cliente') {
          // Solo puede modificar al contacto de esta conversacion (id server-side).
          try {
            const args = JSON.parse(call.function.arguments) as Record<string, unknown>;
            toolResult = await updateContactFromBot(contact.id, args);
          } catch (e) {
            toolResult = JSON.stringify({ ok: false, error: (e as Error).message });
            await logEvent('db', 'error', (e as Error).message);
          }
        } else if (call.function.name === 'consultar_llamadas_agendadas') {
          try {
            toolResult = await getAgendaForContact(contact.id);
            await logEvent('calendar', 'ok', `Bot consulto agenda de ${contact.name || contact.wa_id}`);
          } catch (e) {
            toolResult = JSON.stringify({ ok: false, error: (e as Error).message });
            await logEvent('calendar', 'error', (e as Error).message);
          }
        } else {
          toolResult = JSON.stringify({ ok: false, error: 'Herramienta desconocida' });
        }
        messages.push({ role: 'tool', content: toolResult, tool_call_id: call.id });
      }
      result = await chatWithTools(messages, tools);
    }

    const reply = result.content;
    await logEvent('llm', 'ok', `Respuesta generada (${reply.length} caracteres)`);

    if (reply) {
      const waId = await sendText(contact.wa_id, reply);
      await logEvent('whatsapp_out', 'ok', `Respuesta enviada a ${contact.wa_id}`);
      await saveMessage(opp.id, 'out', 'bot', 'text', reply, null, waId);

      if (opp.stage === 'nuevo') {
        await pool.query(`UPDATE opportunities SET stage = 'en_conversacion' WHERE id = $1 AND stage = 'nuevo'`, [opp.id]);
        const { rows } = await pool.query(
          `SELECT o.*, c.wa_id, c.name AS contact_name FROM opportunities o
           JOIN contacts c ON c.id = o.contact_id WHERE o.id = $1`,
          [opp.id]
        );
        if (rows.length > 0) emit('opportunity:update', rows[0]);
      }
    }
  } catch (e) {
    await logEvent('llm', 'error', (e as Error).message);
  }

  void regenerateSummary(opp.id);
}

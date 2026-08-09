import { pool } from '../db';
import { emit } from '../sockets';
import { logEvent } from '../events';
import { chatWithTools, transcribeAudio, ChatMessage, ToolDefinition } from './groq';
import { sendText, downloadMedia } from './whatsapp';
import {
  sendTelegramText,
  downloadTelegramFile,
  getTelegramUpdates,
  deleteTelegramWebhook,
  getTelegramToken,
  TelegramUpdate,
} from './telegram';
import { getBotStatus, registerSuspiciousAttempt, MAX_INJECTION_ATTEMPTS } from './pause';
import { classifyMessage } from './guard';
import { buildCatalogContext } from './stock';
import { updateContactTool, updateContactFromBot } from './contacts';
import { regenerateSummary } from './summary';
import { getSetting, getModulesConfig, botPermission, isChannelEnabled, ChannelId } from '../settings';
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

interface Contact {
  id: number;
  wa_id: string;
  name: string | null;
  channel: ChannelId;
}

async function upsertContact(
  identifier: string,
  name: string | null,
  channel: ChannelId
): Promise<Contact> {
  const { rows } = await pool.query(
    `INSERT INTO contacts (wa_id, name, channel) VALUES ($1, $2, $3)
     ON CONFLICT (wa_id) DO UPDATE SET name = COALESCE(EXCLUDED.name, contacts.name)
     RETURNING *`,
    [identifier, name, channel]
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
    `SELECT o.*, c.wa_id, c.name AS contact_name, c.channel FROM opportunities o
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
): Promise<Record<string, unknown>> {
  const { rows } = await pool.query(
    `INSERT INTO messages (opportunity_id, direction, sender, type, content, transcription, wa_message_id)
     VALUES ($1, $2, $3, $4, $5, $6, $7) RETURNING *`,
    [opportunityId, direction, sender, type, content, transcription, waMessageId]
  );
  emit('message:new', { opportunityId, message: rows[0] });
  return rows[0];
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

// Tras la primera respuesta del bot, la oportunidad pasa de 'nuevo' a 'en_conversacion'.
async function bumpStageIfNew(opp: { id: number; stage: string }): Promise<void> {
  if (opp.stage !== 'nuevo') return;
  await pool.query(`UPDATE opportunities SET stage = 'en_conversacion' WHERE id = $1 AND stage = 'nuevo'`, [opp.id]);
  const { rows } = await pool.query(
    `SELECT o.*, c.wa_id, c.name AS contact_name, c.channel FROM opportunities o
     JOIN contacts c ON c.id = o.contact_id WHERE o.id = $1`,
    [opp.id]
  );
  if (rows.length > 0) emit('opportunity:update', rows[0]);
}

export interface TurnResult {
  status: 'ok' | 'paused' | 'blocked' | 'empty' | 'error';
  reply: string | null;
}

// Nucleo compartido por TODOS los canales (WhatsApp y API web): chequeo de
// pausa, guardia anti-injection, contexto por permisos y ciclo de tools.
// NO envia la respuesta: cada canal decide como entregarla.
async function generateReply(contact: Contact, opp: { id: number; stage: string }, contentForAi: string): Promise<TurnResult> {
  const status = await getBotStatus(contact.id);
  if (status.is_paused) {
    await logEvent('llm', 'skip', `Bot pausado (${status.paused_reason}); no se responde a ${contact.wa_id}`);
    return { status: 'paused', reply: null };
  }

  if (!contentForAi) {
    await logEvent('llm', 'skip', 'Mensaje sin texto interpretable; no se genera respuesta');
    return { status: 'empty', reply: null };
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
    if (blocked) return { status: 'blocked', reply: null };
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

    const channelLine =
      contact.channel === 'web'
        ? 'Canal de esta conversacion: chat web del sitio (el cliente escribe desde una pagina web, no desde WhatsApp).'
        : contact.channel === 'telegram'
          ? 'Canal de esta conversacion: Telegram.'
          : 'Canal de esta conversacion: WhatsApp.';

    const schedulingContext = `\n\n${nowContextLine()}\n${channelLine}${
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

    // Ciclo de tool-calling: si el modelo pide ejecutar una herramienta, se
    // resuelve localmente y se le devuelve el resultado.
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
    return { status: 'ok', reply: reply || null };
  } catch (e) {
    await logEvent('llm', 'error', (e as Error).message);
    return { status: 'error', reply: null };
  }
}

// ---- Canales con debounce (WhatsApp + Telegram) -----------------------------

// Entrega la respuesta del bot por el transporte del canal. El canal web no
// tiene envio saliente: el widget la recibe al hacer polling de la conversacion.
async function deliverReply(contact: Contact, text: string): Promise<string | null> {
  if (contact.channel === 'web') return null;
  if (contact.channel === 'telegram') return sendTelegramText(contact.wa_id, text);
  return sendText(contact.wa_id, text);
}

// Etiqueta de evento de salida segun el canal (para el monitor).
function outLogTag(channel: ChannelId): 'whatsapp_out' | 'telegram_out' {
  return channel === 'telegram' ? 'telegram_out' : 'whatsapp_out';
}

// Debounce por contacto: tras cada mensaje se espera una ventana corta antes
// de responder; si el cliente manda otro mensaje dentro de la ventana (gente
// que escribe su idea en varios mensajes seguidos), el timer se reinicia y el
// bot responde UNA sola vez con todo el contexto. Vive en memoria: si el
// backend se reinicia justo dentro de la ventana, ese turno no se responde
// (el mensaje queda guardado y visible en el CRM) — compromiso aceptado para
// una espera de ~2 segundos. Se usa para WhatsApp y Telegram por igual.
const DEBOUNCE_MS = Number(process.env.WHATSAPP_DEBOUNCE_MS || 2000);

interface PendingTurn {
  timer: NodeJS.Timeout;
  contact: Contact;
  opp: { id: number; stage: string };
  texts: string[];
}

const pendingTurns = new Map<number, PendingTurn>();

function scheduleAgentReply(contact: Contact, opp: { id: number; stage: string }, text: string): void {
  const prev = pendingTurns.get(contact.id);
  if (prev) {
    clearTimeout(prev.timer);
    if (text) prev.texts.push(text);
    prev.opp = opp;
    prev.timer = setTimeout(() => void flushAgentReply(contact.id), DEBOUNCE_MS);
    return;
  }
  const entry: PendingTurn = {
    contact,
    opp,
    texts: text ? [text] : [],
    timer: setTimeout(() => void flushAgentReply(contact.id), DEBOUNCE_MS),
  };
  pendingTurns.set(contact.id, entry);
}

async function flushAgentReply(contactId: number): Promise<void> {
  const entry = pendingTurns.get(contactId);
  if (!entry) return;
  pendingTurns.delete(contactId);

  // Si el canal se apago mientras corria la ventana de debounce, no se genera
  // ni se envia respuesta por ese canal.
  if (!(await isChannelEnabled(entry.contact.channel))) {
    await logEvent('llm', 'skip', `Canal ${entry.contact.channel} desactivado; no se responde a ${entry.contact.wa_id}`);
    return;
  }

  if (entry.texts.length > 1) {
    await logEvent('llm', 'ok', `Se agruparon ${entry.texts.length} mensajes consecutivos de ${entry.contact.name || entry.contact.wa_id} en un solo turno`);
  }
  // El historial completo sale de la base; el texto unido se usa para el
  // chequeo de contenido y la guardia anti-injection del turno.
  const joined = entry.texts.join('\n');
  const turn = await generateReply(entry.contact, entry.opp, joined);

  if (turn.status === 'ok' && turn.reply) {
    const tag = outLogTag(entry.contact.channel);
    try {
      const msgId = await deliverReply(entry.contact, turn.reply);
      await logEvent(tag, 'ok', `Respuesta enviada a ${entry.contact.wa_id}`);
      await saveMessage(entry.opp.id, 'out', 'bot', 'text', turn.reply, null, msgId);
      await bumpStageIfNew(entry.opp);
    } catch (e) {
      await logEvent(tag, 'error', (e as Error).message);
    }
  }

  void regenerateSummary(entry.opp.id);
}

// ---- Canal WhatsApp (webhook de Meta) ---------------------------------------

export async function handleIncomingMessage(msg: IncomingMessage): Promise<void> {
  // Deduplicacion: Meta reintenta webhooks; si ya procesamos este wa_message_id, salimos.
  const dup = await pool.query('SELECT 1 FROM messages WHERE wa_message_id = $1', [msg.waMessageId]);
  if (dup.rows.length > 0) return;

  const contact = await upsertContact(msg.from, msg.profileName, 'whatsapp');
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

  // La respuesta no se genera aca: se agenda con debounce para dar tiempo a
  // que lleguen mensajes consecutivos del mismo cliente.
  scheduleAgentReply(contact, opp, contentForAi);
}

// ---- Canal Telegram (long-polling) ------------------------------------------

// Procesa un update de Telegram: mismo pipeline que WhatsApp (upsert de
// contacto, oportunidad, transcripcion de voz, debounce y respuesta).
export async function handleTelegramMessage(update: TelegramUpdate): Promise<void> {
  const m = update.message;
  if (!m || m.from?.is_bot) return; // se ignoran ediciones, canales y otros bots

  const chatId = m.chat.id;
  const identifier = `tg:${chatId}`;
  const messageId = `tg:${chatId}:${m.message_id}`;

  // Deduplicacion: si un reinicio reentrega un update ya procesado, salimos.
  const dup = await pool.query('SELECT 1 FROM messages WHERE wa_message_id = $1', [messageId]);
  if (dup.rows.length > 0) return;

  const name =
    [m.from?.first_name, m.from?.last_name].filter(Boolean).join(' ').trim() ||
    (m.from?.username ? `@${m.from.username}` : null);

  const contact = await upsertContact(identifier, name, 'telegram');
  const opp = await findOrCreateOpportunity(contact.id);
  await logEvent('telegram_in', 'ok', `Mensaje entrante de ${contact.name || identifier} (oportunidad ${opp.id})`);

  let contentForAi = m.text || '';
  let transcription: string | null = null;
  let displayContent = m.text || '';
  let msgType = 'text';

  const voice = m.voice || m.audio;
  if (voice?.file_id) {
    msgType = 'audio';
    displayContent = '[Nota de voz]';
    try {
      const { buffer, mimeType } = await downloadTelegramFile(voice.file_id);
      transcription = await transcribeAudio(buffer, voice.mime_type || mimeType);
      contentForAi = transcription;
      await logEvent('whisper', 'ok', `Nota de voz de Telegram transcrita: "${transcription.slice(0, 80)}"`);
    } catch (e) {
      await logEvent('whisper', 'error', (e as Error).message);
      contentForAi = '';
    }
  } else if (!m.text) {
    msgType = 'other';
    displayContent = '[Mensaje no soportado]';
    contentForAi = '';
  }

  await saveMessage(opp.id, 'in', 'cliente', msgType, displayContent, transcription, messageId);
  scheduleAgentReply(contact, opp, contentForAi);
}

const sleep = (ms: number): Promise<void> => new Promise((r) => setTimeout(r, ms));

// Worker de long-polling: mantiene una peticion abierta a getUpdates y procesa
// los mensajes. Respeta el interruptor del canal (si Telegram esta apagado en
// Ajustes, deja de sondear) y espera si no hay token configurado. Corre en un
// bucle de por vida; los errores hacen backoff sin tumbar el proceso.
export function startTelegramWorker(): void {
  let offset = 0;
  let webhookCleared = false;

  const loop = async (): Promise<void> => {
    // eslint-disable-next-line no-constant-condition
    for (;;) {
      try {
        if (!(await isChannelEnabled('telegram'))) {
          webhookCleared = false;
          await sleep(5000);
          continue;
        }
        const token = await getTelegramToken();
        if (!token) {
          await sleep(10000);
          continue;
        }
        if (!webhookCleared) {
          await deleteTelegramWebhook(token);
          webhookCleared = true;
          await logEvent('telegram_in', 'ok', 'Canal Telegram activo (long-polling iniciado)');
        }
        const updates = await getTelegramUpdates(token, offset, 30);
        for (const u of updates) {
          offset = Math.max(offset, u.update_id + 1);
          try {
            await handleTelegramMessage(u);
          } catch (e) {
            await logEvent('telegram_in', 'error', (e as Error).message);
          }
        }
      } catch (e) {
        // Token invalido, red caida o conflicto de webhook: se reintenta con backoff.
        await logEvent('telegram_in', 'error', (e as Error).message);
        webhookCleared = false;
        await sleep(5000);
      }
    }
  };

  void loop();
}

// ---- Canal web (API publica /v1) --------------------------------------------

export interface WebTurnResponse {
  status: TurnResult['status'];
  reply: string | null;
  contactId: number;
  opportunityId: number;
  botActive: boolean;
}

export async function handleWebMessage(
  visitorId: string,
  visitorName: string | null,
  text: string
): Promise<WebTurnResponse> {
  const identifier = `web:${visitorId}`;
  const contact = await upsertContact(identifier, visitorName, 'web');
  const opp = await findOrCreateOpportunity(contact.id);
  await logEvent('web_api', 'ok', `Mensaje web de ${contact.name || visitorId.slice(0, 12)} (oportunidad ${opp.id})`);

  await saveMessage(opp.id, 'in', 'cliente', 'text', text, null, null);

  const turn = await generateReply(contact, opp, text);

  if (turn.status === 'ok' && turn.reply) {
    // En el canal web no hay "envio": la respuesta viaja en el mismo HTTP
    // response y el CRM la ve en vivo por el socket al guardarla.
    await saveMessage(opp.id, 'out', 'bot', 'text', turn.reply, null, null);
    await bumpStageIfNew(opp);
  }

  void regenerateSummary(opp.id);

  const status = await getBotStatus(contact.id);
  return {
    status: turn.status,
    reply: turn.reply,
    contactId: contact.id,
    opportunityId: opp.id,
    botActive: !status.is_paused,
  };
}

// Mensajes de la conversacion activa de un visitante web (para el polling del
// widget: asi recibe tambien las respuestas manuales del asesor humano).
export async function getWebConversation(
  visitorId: string,
  afterId: number
): Promise<{ contactId: number | null; opportunityId: number | null; botActive: boolean; messages: Record<string, unknown>[] }> {
  const identifier = `web:${visitorId}`;
  const { rows: contacts } = await pool.query('SELECT id FROM contacts WHERE wa_id = $1', [identifier]);
  if (contacts.length === 0) return { contactId: null, opportunityId: null, botActive: true, messages: [] };
  const contactId = contacts[0].id;

  const { rows: opps } = await pool.query(
    `SELECT id FROM opportunities WHERE contact_id = $1 ORDER BY created_at DESC LIMIT 1`,
    [contactId]
  );
  if (opps.length === 0) return { contactId, opportunityId: null, botActive: true, messages: [] };
  const opportunityId = opps[0].id;

  const { rows: messages } = await pool.query(
    `SELECT id, direction, sender, type, content, created_at
     FROM messages WHERE opportunity_id = $1 AND id > $2
     ORDER BY id ASC LIMIT 50`,
    [opportunityId, afterId]
  );
  const status = await getBotStatus(contactId);
  return { contactId, opportunityId, botActive: !status.is_paused, messages };
}

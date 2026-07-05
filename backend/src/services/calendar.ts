import { pool } from '../db';
import { emit } from '../sockets';
import { logEvent } from '../events';
import { ToolDefinition } from './groq';

export const TIMEZONE = process.env.TIMEZONE || 'America/Santo_Domingo';

export const scheduleCallTool: ToolDefinition = {
  type: 'function',
  function: {
    name: 'agendar_llamada',
    description:
      'Agenda una llamada telefonica con un asesor humano de la empresa. Usala SOLO cuando el cliente pida o acepte explicitamente agendar una llamada, y ya te haya confirmado fecha y hora. Antes de usarla debes preguntar al cliente que dia y a que hora le conviene.',
    parameters: {
      type: 'object',
      properties: {
        fecha_hora: {
          type: 'string',
          description:
            'Fecha y hora acordadas con el cliente en formato ISO 8601 local, por ejemplo 2026-07-06T15:30. Debe ser una fecha futura.',
        },
        tema: {
          type: 'string',
          description: 'Tema breve de la llamada, por ejemplo "Cotizacion de tienda en linea".',
        },
      },
      required: ['fecha_hora', 'tema'],
    },
  },
};

export interface AppointmentInput {
  contactId: number;
  opportunityId: number | null;
  title: string;
  scheduledAt: string; // ISO local (sin zona) o con zona
  notes?: string;
  durationMinutes?: number;
  createdBy: 'bot' | 'humano';
}

// Busca una cita pendiente del mismo contacto cerca del horario propuesto
// (ventana de +/- 60 min). Evita que el bot agende duplicados de la misma
// reunion con temas ligeramente distintos.
export async function findConflictingAppointment(
  contactId: number,
  scheduledAt: string
): Promise<{ id: number; title: string; scheduled_at: string } | null> {
  const { rows } = await pool.query(
    `SELECT id, title, scheduled_at FROM appointments
     WHERE contact_id = $1 AND status = 'agendada'
       AND scheduled_at BETWEEN $2::timestamptz - interval '60 minutes'
                            AND $2::timestamptz + interval '60 minutes'
     ORDER BY scheduled_at ASC LIMIT 1`,
    [contactId, scheduledAt]
  );
  return rows.length > 0 ? rows[0] : null;
}

export async function createAppointment(input: AppointmentInput): Promise<Record<string, unknown>> {
  const { rows } = await pool.query(
    `INSERT INTO appointments (contact_id, opportunity_id, title, notes, scheduled_at, duration_minutes, created_by)
     VALUES ($1, $2, $3, $4, $5::timestamptz, $6, $7)
     RETURNING *`,
    [
      input.contactId,
      input.opportunityId,
      input.title,
      input.notes || '',
      input.scheduledAt,
      input.durationMinutes || 30,
      input.createdBy,
    ]
  );
  const appt = rows[0];
  const { rows: full } = await pool.query(
    `SELECT a.*, c.name AS contact_name, c.wa_id FROM appointments a
     JOIN contacts c ON c.id = a.contact_id WHERE a.id = $1`,
    [appt.id]
  );
  emit('appointment:new', full[0]);
  await logEvent(
    'calendar',
    'ok',
    `Llamada agendada (${input.createdBy}): "${input.title}" — ${new Date(appt.scheduled_at).toLocaleString('es', { timeZone: TIMEZONE })}`
  );
  return full[0];
}

// Interpreta la fecha ISO local que entrega el LLM como hora local del negocio.
// Si ya trae zona horaria explicita se respeta.
export function normalizeLocalDatetime(isoLocal: string): string {
  const hasZone = /[zZ]|[+-]\d{2}:?\d{2}$/.test(isoLocal);
  if (hasZone) return isoLocal;
  // Zona fija de Republica Dominicana (UTC-4, sin horario de verano).
  return `${isoLocal}-04:00`;
}

export function nowContextLine(): string {
  const now = new Date().toLocaleString('es', {
    timeZone: TIMEZONE,
    dateStyle: 'full',
    timeStyle: 'short',
  });
  return `Fecha y hora actual: ${now} (zona horaria: ${TIMEZONE}).`;
}

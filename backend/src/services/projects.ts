import { pool } from '../db';
import { ToolDefinition } from './groq';
import { TIMEZONE } from './calendar';

export const PROJECT_STATUS_LABELS: Record<string, string> = {
  pendiente: 'Pendiente',
  en_desarrollo: 'En desarrollo',
  en_revision: 'En revision',
  finalizado: 'Finalizado',
  cancelado: 'Cancelado',
};

// Herramientas de SOLO LECTURA para el bot. No reciben identificadores de
// cliente: el contact_id se inyecta siempre del lado del servidor con el
// contacto que esta escribiendo, para que un cliente nunca pueda consultar
// proyectos o citas de otra persona.
export const queryProjectsTool: ToolDefinition = {
  type: 'function',
  function: {
    name: 'consultar_proyectos',
    description:
      'Consulta los proyectos que la empresa tiene registrados PARA ESTE CLIENTE (el que esta escribiendo). Usala cuando el cliente pregunte por el estado, avance o detalles de su proyecto. Devuelve nombre, estado, descripcion y campos de cada proyecto del cliente.',
    parameters: { type: 'object', properties: {}, required: [] },
  },
};

export const queryAgendaTool: ToolDefinition = {
  type: 'function',
  function: {
    name: 'consultar_llamadas_agendadas',
    description:
      'Consulta las llamadas/reuniones agendadas DE ESTE CLIENTE (el que esta escribiendo). Usala cuando el cliente pregunte si tiene alguna llamada agendada, cuando es su reunion, etc.',
    parameters: { type: 'object', properties: {}, required: [] },
  },
};

export async function getProjectsForContact(contactId: number): Promise<string> {
  const { rows } = await pool.query(
    `SELECT name, description, status, custom_fields, created_at, finished_at
     FROM projects WHERE contact_id = $1 ORDER BY created_at DESC`,
    [contactId]
  );
  if (rows.length === 0) {
    return JSON.stringify({
      proyectos: [],
      mensaje: 'Este cliente no tiene proyectos registrados con la empresa.',
    });
  }
  const proyectos = rows.map((p) => ({
    nombre: p.name,
    estado: PROJECT_STATUS_LABELS[p.status] || p.status,
    descripcion: p.description || '',
    campos: p.custom_fields || {},
    creado: new Date(p.created_at).toLocaleDateString('es', { timeZone: TIMEZONE }),
    finalizado: p.finished_at
      ? new Date(p.finished_at).toLocaleDateString('es', { timeZone: TIMEZONE })
      : null,
  }));
  return JSON.stringify({ proyectos });
}

// Bloque de contexto que se inyecta SIEMPRE en el system prompt con los datos
// del cliente que esta escribiendo (nunca de otros). Esto garantiza que el bot
// conozca los proyectos/citas del cliente sin depender de que invoque una tool.
export async function buildClientContext(
  contactId: number,
  contactName: string | null,
  waId: string,
  include: { projects: boolean; agenda: boolean; contactData?: boolean } = { projects: true, agenda: true }
): Promise<string> {
  if (!include.projects && !include.agenda && !include.contactData) return '';
  const lines: string[] = [
    `\n\nINFORMACION INTERNA SOBRE ESTE CLIENTE (${contactName || 'sin nombre'}, tel ${waId}):`,
  ];

  if (include.contactData) {
    const { buildContactDataLines } = await import('./contacts');
    lines.push(...(await buildContactDataLines(contactId)));
  }

  const { rows: projects } = include.projects
    ? await pool.query(
        `SELECT name, description, status, custom_fields, created_at, finished_at
         FROM projects WHERE contact_id = $1 ORDER BY created_at DESC LIMIT 10`,
        [contactId]
      )
    : { rows: [] };
  if (!include.projects) {
    // Modulo de proyectos sin permiso de lectura: no se expone nada al bot.
  } else if (projects.length === 0) {
    lines.push('- Proyectos registrados: ninguno.');
  } else {
    lines.push('- Proyectos registrados:');
    for (const p of projects) {
      const campos = Object.entries((p.custom_fields as Record<string, string>) || {})
        .map(([k, v]) => `${k}: ${v}`)
        .join(', ');
      lines.push(
        `  * "${p.name}" — Estado: ${PROJECT_STATUS_LABELS[p.status] || p.status}.` +
          (campos ? ` Datos: ${campos}.` : '') +
          (p.description ? ` Detalles: ${p.description}` : '') +
          (p.finished_at
            ? ` (Finalizado el ${new Date(p.finished_at).toLocaleDateString('es', { timeZone: TIMEZONE })})`
            : '')
      );
    }
  }

  if (include.agenda) {
    const { rows: appts } = await pool.query(
      `SELECT title, scheduled_at FROM appointments
       WHERE contact_id = $1 AND status = 'agendada' AND scheduled_at >= now()
       ORDER BY scheduled_at ASC LIMIT 5`,
      [contactId]
    );
    if (appts.length === 0) {
      lines.push('- Llamadas agendadas pendientes: ninguna.');
    } else {
      lines.push('- Llamadas agendadas pendientes:');
      for (const a of appts) {
        lines.push(
          `  * "${a.title}" — ${new Date(a.scheduled_at).toLocaleString('es', {
            timeZone: TIMEZONE,
            dateStyle: 'full',
            timeStyle: 'short',
          })}`
        );
      }
    }
  }

  lines.push(
    'Usa esta informacion cuando el cliente pregunte por SUS proyectos, avances, precios acordados o citas. Si el proyecto ya tiene un precio o cotizacion en sus detalles, puedes compartirlo con este cliente. NUNCA compartas informacion de proyectos o citas de otros clientes.'
  );
  return lines.join('\n');
}

export async function getAgendaForContact(contactId: number): Promise<string> {
  const { rows } = await pool.query(
    `SELECT title, scheduled_at, status FROM appointments
     WHERE contact_id = $1 AND status = 'agendada' AND scheduled_at >= now()
     ORDER BY scheduled_at ASC LIMIT 10`,
    [contactId]
  );
  if (rows.length === 0) {
    return JSON.stringify({
      llamadas: [],
      mensaje: 'Este cliente no tiene llamadas agendadas pendientes.',
    });
  }
  const llamadas = rows.map((a) => ({
    tema: a.title,
    fecha_hora: new Date(a.scheduled_at).toLocaleString('es', {
      timeZone: TIMEZONE,
      dateStyle: 'full',
      timeStyle: 'short',
    }),
  }));
  return JSON.stringify({ llamadas });
}

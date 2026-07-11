import { pool } from '../db';
import { emit } from '../sockets';
import { logEvent } from '../events';
import { ToolDefinition } from './groq';

// Herramienta de escritura del bot sobre el modulo Clientes. Solo puede tocar
// al contacto de la conversacion actual (el contact_id se inyecta server-side),
// nunca el numero de WhatsApp (identificador de Meta) ni las notas internas.
export const updateContactTool: ToolDefinition = {
  type: 'function',
  function: {
    name: 'actualizar_datos_cliente',
    description:
      'Guarda o corrige datos del cliente con el que estas hablando (nombre, telefono, email, empresa o campos personalizados) cuando el cliente te los proporcione en la conversacion. Usala solo con datos que el propio cliente te haya dado explicitamente.',
    parameters: {
      type: 'object',
      properties: {
        nombre: { type: 'string', description: 'Nombre completo del cliente' },
        telefono: { type: 'string', description: 'Numero de telefono de contacto del cliente (con codigo de pais si lo dio)' },
        email: { type: 'string', description: 'Correo electronico del cliente' },
        empresa: { type: 'string', description: 'Nombre de la empresa del cliente' },
        campos_personalizados: {
          type: 'object',
          description: 'Otros datos utiles como pares campo/valor, por ejemplo {"Ciudad": "Santo Domingo"}',
          additionalProperties: { type: 'string' },
        },
      },
      required: [],
    },
  },
};

function clean(value: unknown, maxLen = 200): string | null {
  if (typeof value !== 'string') return null;
  const v = value.replace(/[\r\n]/g, ' ').trim().slice(0, maxLen);
  return v || null;
}

export async function updateContactFromBot(
  contactId: number,
  args: { nombre?: unknown; telefono?: unknown; email?: unknown; empresa?: unknown; campos_personalizados?: unknown }
): Promise<string> {
  const nombre = clean(args.nombre);
  const telefono = clean(args.telefono, 40);
  const email = clean(args.email);
  const empresa = clean(args.empresa);

  let campos: Record<string, string> | null = null;
  if (args.campos_personalizados && typeof args.campos_personalizados === 'object') {
    campos = {};
    for (const [k, v] of Object.entries(args.campos_personalizados as Record<string, unknown>).slice(0, 10)) {
      const key = clean(k, 60);
      const val = clean(v, 300);
      if (key && val) campos[key] = val;
    }
    if (Object.keys(campos).length === 0) campos = null;
  }

  // El telefono de contacto va a custom_fields: el wa_id (identidad del canal)
  // es inmutable, y en el canal web ni siquiera es un numero real.
  if (telefono) {
    campos = { ...(campos || {}), ['Teléfono']: telefono };
  }

  if (!nombre && !email && !empresa && !campos) {
    return JSON.stringify({ ok: false, error: 'No se proporciono ningun dato valido para guardar' });
  }

  // custom_fields se fusiona (||) para no borrar campos que ya cargo el admin.
  await pool.query(
    `UPDATE contacts SET
       name = COALESCE($1, name),
       email = COALESCE($2, email),
       company = COALESCE($3, company),
       custom_fields = CASE WHEN $4::jsonb IS NULL THEN custom_fields ELSE custom_fields || $4::jsonb END
     WHERE id = $5`,
    [nombre, email, empresa, campos ? JSON.stringify(campos) : null, contactId]
  );
  const { rows } = await pool.query('SELECT * FROM contacts WHERE id = $1', [contactId]);
  emit('contact:update', rows[0]);

  const guardado: string[] = [];
  if (nombre) guardado.push(`nombre: ${nombre}`);
  if (email) guardado.push(`email: ${email}`);
  if (empresa) guardado.push(`empresa: ${empresa}`);
  if (campos) guardado.push(`campos: ${Object.keys(campos).join(', ')}`);
  await logEvent('db', 'ok', `Bot guardo datos del cliente #${contactId} (${guardado.join('; ')})`);

  return JSON.stringify({ ok: true, guardado });
}

// Datos del cliente que el bot puede LEER (las notas internas quedan fuera).
export async function buildContactDataLines(contactId: number): Promise<string[]> {
  const { rows } = await pool.query(
    'SELECT name, email, company, custom_fields FROM contacts WHERE id = $1',
    [contactId]
  );
  if (rows.length === 0) return [];
  const c = rows[0];
  const datos: string[] = [];
  if (c.email) datos.push(`email: ${c.email}`);
  if (c.company) datos.push(`empresa: ${c.company}`);
  for (const [k, v] of Object.entries((c.custom_fields as Record<string, string>) || {})) {
    datos.push(`${k}: ${v}`);
  }
  if (datos.length === 0) return ['- Datos de contacto registrados: solo nombre y telefono.'];
  return [`- Datos de contacto registrados: ${datos.join('; ')}.`];
}

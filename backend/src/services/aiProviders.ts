import { pool } from '../db';
import { getSetting } from '../settings';

// ============================================================================
// Proveedores de IA multi-marca. Todos se asumen COMPATIBLES CON LA API DE
// OpenAI (chat/completions y audio/transcriptions), que es el estandar que
// exponen Groq, NVIDIA NIM, OpenAI, OpenRouter, Together, DeepInfra, etc.
// Agregar un proveedor = guardar su base_url + api_key. Luego se asigna, por
// cada uso (chat / transcripcion / filtro), que proveedor y que modelo usar.
//
// Las API keys de los proveedores viven en la tabla ai_providers (base de
// datos persistente), no en el .env: son una lista dinamica.
// ============================================================================

export type AiUsage = 'chat' | 'whisper' | 'guard';

export interface AiProviderRow {
  id: number;
  name: string;
  base_url: string;
  api_key: string;
  created_at: string;
}

export interface AiProviderPublic {
  id: number;
  name: string;
  base_url: string;
  has_key: boolean;
  created_at: string;
}

export interface Assignment {
  providerId: number | null;
  model: string;
}

export type Assignments = Record<AiUsage, Assignment>;

const EMPTY_ASSIGNMENTS: Assignments = {
  chat: { providerId: null, model: '' },
  whisper: { providerId: null, model: '' },
  guard: { providerId: null, model: '' },
};

// Cache en memoria (se recarga tras cada mutacion) para no golpear la base en
// cada mensaje. Todas las mutaciones pasan por este modulo.
let providersCache: AiProviderRow[] = [];
let assignmentsCache: Assignments = { ...EMPTY_ASSIGNMENTS };

function parseAssignments(raw: string | null | undefined): Assignments {
  const out: Assignments = {
    chat: { ...EMPTY_ASSIGNMENTS.chat },
    whisper: { ...EMPTY_ASSIGNMENTS.whisper },
    guard: { ...EMPTY_ASSIGNMENTS.guard },
  };
  if (!raw) return out;
  try {
    const parsed = JSON.parse(raw) as Partial<Assignments>;
    for (const u of ['chat', 'whisper', 'guard'] as AiUsage[]) {
      const a = parsed[u];
      if (a && typeof a === 'object') {
        out[u] = {
          providerId: typeof a.providerId === 'number' ? a.providerId : null,
          model: typeof a.model === 'string' ? a.model : '',
        };
      }
    }
  } catch {
    /* JSON invalido: se devuelve el vacio */
  }
  return out;
}

export async function reloadAiCache(): Promise<void> {
  const { rows } = await pool.query('SELECT * FROM ai_providers ORDER BY created_at ASC');
  providersCache = rows;
  const res = await pool.query("SELECT value FROM settings WHERE key = 'ai_assignments'");
  assignmentsCache = parseAssignments(res.rows[0]?.value);
}

// Resuelve el proveedor+modelo efectivo para un uso. Devuelve null si no esta
// configurado (sin proveedor asignado, sin modelo o sin api key).
export interface ResolvedUsage {
  baseUrl: string;
  apiKey: string;
  model: string;
  providerName: string;
}

export function resolveUsage(usage: AiUsage): ResolvedUsage | null {
  const a = assignmentsCache[usage];
  if (!a || !a.providerId || !a.model) return null;
  const p = providersCache.find((x) => x.id === a.providerId);
  if (!p || !p.api_key) return null;
  return {
    baseUrl: p.base_url.replace(/\/+$/, ''),
    apiKey: p.api_key,
    model: a.model,
    providerName: p.name,
  };
}

// ---- CRUD de proveedores ----------------------------------------------------

function toPublic(p: AiProviderRow): AiProviderPublic {
  return { id: p.id, name: p.name, base_url: p.base_url, has_key: Boolean(p.api_key), created_at: p.created_at };
}

export async function listProviders(): Promise<AiProviderPublic[]> {
  const { rows } = await pool.query('SELECT * FROM ai_providers ORDER BY created_at ASC');
  return rows.map(toPublic);
}

export async function createProvider(name: string, baseUrl: string, apiKey: string): Promise<AiProviderPublic> {
  const { rows } = await pool.query(
    'INSERT INTO ai_providers (name, base_url, api_key) VALUES ($1, $2, $3) RETURNING *',
    [name.trim(), baseUrl.trim(), apiKey]
  );
  await reloadAiCache();
  return toPublic(rows[0]);
}

export async function updateProvider(
  id: number,
  fields: { name?: string; base_url?: string; api_key?: string }
): Promise<AiProviderPublic | null> {
  const { rows: existing } = await pool.query('SELECT id FROM ai_providers WHERE id = $1', [id]);
  if (existing.length === 0) return null;
  await pool.query(
    `UPDATE ai_providers SET
       name = COALESCE($1, name),
       base_url = COALESCE($2, base_url),
       api_key = CASE WHEN $3 THEN $4 ELSE api_key END
     WHERE id = $5`,
    [
      typeof fields.name === 'string' ? fields.name.trim() : null,
      typeof fields.base_url === 'string' ? fields.base_url.trim() : null,
      // Solo se reemplaza la key si viene una nueva no vacia.
      typeof fields.api_key === 'string' && fields.api_key.length > 0,
      fields.api_key || '',
      id,
    ]
  );
  await reloadAiCache();
  const { rows } = await pool.query('SELECT * FROM ai_providers WHERE id = $1', [id]);
  return toPublic(rows[0]);
}

// Devuelve los usos que dependen del proveedor (para bloquear su borrado).
export function usagesUsingProvider(id: number): AiUsage[] {
  return (['chat', 'whisper', 'guard'] as AiUsage[]).filter((u) => assignmentsCache[u].providerId === id);
}

export async function deleteProvider(id: number): Promise<void> {
  await pool.query('DELETE FROM ai_providers WHERE id = $1', [id]);
  await reloadAiCache();
}

// ---- Asignaciones -----------------------------------------------------------

export async function getAssignments(): Promise<Assignments> {
  return assignmentsCache;
}

export async function saveAssignments(next: Assignments): Promise<void> {
  await pool.query(
    `INSERT INTO settings (key, value) VALUES ('ai_assignments', $1)
     ON CONFLICT (key) DO UPDATE SET value = EXCLUDED.value`,
    [JSON.stringify(next)]
  );
  await reloadAiCache();
}

export function providerExists(id: number): boolean {
  return providersCache.some((p) => p.id === id);
}

// ---- Migracion desde la config Groq previa ----------------------------------
// Si no hay proveedores, crea "Groq" con la config actual y asigna los 3 usos.
// Deja el sistema funcionando identico tras el deploy, sin reconfigurar nada.
export async function ensureDefaultProvider(): Promise<void> {
  const { rows } = await pool.query('SELECT COUNT(*)::int AS n FROM ai_providers');
  if (rows[0].n > 0) {
    await reloadAiCache();
    return;
  }
  const apiKey = (await getSetting('groq_api_key')) || process.env.GROQ_API_KEY || '';
  const chatModel = (await getSetting('groq_chat_model')) || 'llama-3.3-70b-versatile';
  const whisperModel = (await getSetting('groq_whisper_model')) || 'whisper-large-v3-turbo';
  const guardModel = (await getSetting('groq_guard_model')) || 'llama-3.1-8b-instant';

  const ins = await pool.query(
    "INSERT INTO ai_providers (name, base_url, api_key) VALUES ('Groq', 'https://api.groq.com/openai/v1', $1) RETURNING id",
    [apiKey]
  );
  const pid = ins.rows[0].id as number;
  const assignments: Assignments = {
    chat: { providerId: pid, model: chatModel },
    whisper: { providerId: pid, model: whisperModel },
    guard: { providerId: pid, model: guardModel },
  };
  await saveAssignments(assignments);
  console.log('Proveedores de IA: migrado Groq como proveedor por defecto y asignado a los 3 usos.');
}

import crypto from 'crypto';
import { pool } from '../db';

// ============================================================================
// Tokens de la API publica (/v1). Reglas:
//  - El token en claro se muestra UNA sola vez al crearlo; en la base solo
//    vive su hash SHA-256 (el token tiene 160 bits de entropia, es seguro
//    hashearlo sin salt y permite busqueda directa por hash).
//  - Permisos granulares por modulo, mismo vocabulario que el bot
//    ('none' | 'read' | 'read_write'). Hoy tienen endpoint: chat y stock.
//  - request_count/last_used_at se actualizan en cada solicitud autenticada.
//  - Borrar el token (o marcarlo revocado) lo invalida en la siguiente
//    solicitud: la verificacion SIEMPRE consulta la base, sin cache.
// ============================================================================

export type TokenPermLevel = 'none' | 'read' | 'read_write';

export interface TokenPermissions {
  chat: TokenPermLevel;
  stock: TokenPermLevel;
  projects: TokenPermLevel;
  calendar: TokenPermLevel;
  contacts: TokenPermLevel;
}

export const DEFAULT_TOKEN_PERMISSIONS: TokenPermissions = {
  chat: 'read_write',
  stock: 'none',
  projects: 'none',
  calendar: 'none',
  contacts: 'none',
};

export interface ApiTokenRow {
  id: number;
  name: string;
  token_prefix: string;
  permissions: TokenPermissions;
  request_count: string; // BIGINT llega como string desde pg
  message_count: string; // solo mensajes de chat enviados (POST); el resto son sondeos/otros
  last_used_at: string | null;
  revoked_at: string | null;
  created_at: string;
}

function sha256(value: string): string {
  return crypto.createHash('sha256').update(value).digest('hex');
}

export function sanitizePermissions(raw: unknown): TokenPermissions {
  const out = { ...DEFAULT_TOKEN_PERMISSIONS };
  if (raw && typeof raw === 'object') {
    for (const key of Object.keys(out) as (keyof TokenPermissions)[]) {
      const v = (raw as Record<string, unknown>)[key];
      if (v === 'none' || v === 'read' || v === 'read_write') out[key] = v;
    }
  }
  return out;
}

export async function createToken(
  name: string,
  permissions: TokenPermissions
): Promise<{ token: string; row: ApiTokenRow }> {
  const token = `botcrm_${crypto.randomBytes(20).toString('hex')}`;
  const prefix = token.slice(0, 14);
  const { rows } = await pool.query(
    `INSERT INTO api_tokens (name, token_hash, token_prefix, permissions)
     VALUES ($1, $2, $3, $4)
     RETURNING id, name, token_prefix, permissions, request_count, message_count, last_used_at, revoked_at, created_at`,
    [name, sha256(token), prefix, JSON.stringify(permissions)]
  );
  return { token, row: rows[0] };
}

export async function listTokens(): Promise<ApiTokenRow[]> {
  const { rows } = await pool.query(
    `SELECT id, name, token_prefix, permissions, request_count, message_count, last_used_at, revoked_at, created_at
     FROM api_tokens ORDER BY created_at DESC`
  );
  return rows;
}

// Cuenta un mensaje de chat enviado con el token (los GET de sondeo del
// widget solo suman al request_count total). Fire-and-forget.
export function countMessage(tokenId: number): void {
  void pool
    .query('UPDATE api_tokens SET message_count = message_count + 1 WHERE id = $1', [tokenId])
    .catch(() => {});
}

export async function deleteToken(id: number): Promise<boolean> {
  const { rowCount } = await pool.query('DELETE FROM api_tokens WHERE id = $1', [id]);
  return (rowCount || 0) > 0;
}

// Verifica un token en claro. Devuelve la fila si es valido y no esta revocado.
export async function verifyToken(rawToken: string): Promise<(ApiTokenRow & { token_hash: string }) | null> {
  if (!rawToken || !rawToken.startsWith('botcrm_') || rawToken.length > 200) return null;
  const { rows } = await pool.query(
    `SELECT * FROM api_tokens WHERE token_hash = $1 AND revoked_at IS NULL`,
    [sha256(rawToken)]
  );
  if (rows.length === 0) return null;
  // Contador y ultimo uso: fire-and-forget para no frenar la respuesta.
  void pool
    .query('UPDATE api_tokens SET request_count = request_count + 1, last_used_at = now() WHERE id = $1', [
      rows[0].id,
    ])
    .catch(() => {});
  return rows[0];
}

export function tokenPermission(row: { permissions: TokenPermissions }, moduleId: keyof TokenPermissions): TokenPermLevel {
  const p = row.permissions?.[moduleId];
  return p === 'read' || p === 'read_write' ? p : 'none';
}

// ---- Rate limiting por token (en memoria) -----------------------------------
const RPM_LIMIT = Number(process.env.PUBLIC_API_RPM || 60);
const buckets = new Map<number, { count: number; windowStart: number }>();

export function isTokenRateLimited(tokenId: number): boolean {
  const now = Date.now();
  const b = buckets.get(tokenId);
  if (!b || now - b.windowStart > 60_000) {
    buckets.set(tokenId, { count: 1, windowStart: now });
    return false;
  }
  b.count++;
  return b.count > RPM_LIMIT;
}

setInterval(() => {
  const now = Date.now();
  for (const [id, b] of buckets) {
    if (now - b.windowStart > 120_000) buckets.delete(id);
  }
}, 60_000).unref();

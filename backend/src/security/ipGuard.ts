import fs from 'fs';
import path from 'path';
import { Request } from 'express';

// ============================================================================
// Guardia de IP para el login (proteccion contra fuerza bruta).
//
// Reglas (configurables por entorno):
//   - COOLDOWN_THRESHOLD (def 3) intentos fallidos  -> cooldown de COOLDOWN_MINUTES (def 30 min)
//   - mas de BAN_THRESHOLD (def 5) intentos fallidos -> bloqueo de BAN_HOURS (def 24 h)
//
// Persistencia:
//   - En memoria (Map) para velocidad.
//   - En disco, dentro de una carpeta del BACKEND (SECURITY_DIR, def /app/security),
//     nunca servida al frontend. Los datos sobreviven reinicios del contenedor.
//
// Solo protege el endpoint de login; el webhook de Meta y el resto del API no
// pasan por aqui, de modo que la funcionalidad del CRM y del bot no se ve afectada.
// ============================================================================

const SECURITY_DIR = process.env.SECURITY_DIR || path.join(process.cwd(), 'security');
const STATE_FILE = path.join(SECURITY_DIR, 'blocked-ips.json');
const LOG_FILE = path.join(SECURITY_DIR, 'security-events.log');

const COOLDOWN_THRESHOLD = Number(process.env.LOGIN_COOLDOWN_THRESHOLD || 3);
const COOLDOWN_MS = Number(process.env.LOGIN_COOLDOWN_MINUTES || 30) * 60 * 1000;
const BAN_THRESHOLD = Number(process.env.LOGIN_BAN_THRESHOLD || 5);
const BAN_MS = Number(process.env.LOGIN_BAN_HOURS || 24) * 60 * 60 * 1000;
const WINDOW_MS = Number(process.env.LOGIN_WINDOW_MINUTES || 60) * 60 * 1000;

interface GeoInfo {
  country?: string;
  countryCode?: string;
  region?: string;
  city?: string;
  lat?: number;
  lon?: number;
  isp?: string;
  org?: string;
  note?: string;
}

interface IpRecord {
  ip: string;
  countryCode: string | null;
  geo: GeoInfo | null;
  failedAttempts: number;
  windowStart: number;
  blockedUntil: number | null;
  level: 'cooldown' | 'banned' | null;
  permanent?: boolean;
  wasBlocked: boolean;
  firstSeen: string;
  lastAttempt: string;
  lastUserAgent: string | null;
}

export type SecLevel = 'VIEW' | 'OK' | 'FAIL' | 'COOLDOWN' | 'BAN';

const records = new Map<string, IpRecord>();
const geoCache = new Map<string, GeoInfo>();
const lastViewLog = new Map<string, number>(); // dedup de vistas repetidas por IP
let dirty = false;
let eventCount = 0;

// ---- Utilidades de IP -------------------------------------------------------

// IP real del cliente. Detras del tunel de Cloudflare + nginx, la IP de origen
// viaja en CF-Connecting-IP; req.socket seria la IP interna de Docker.
export function getClientIp(req: Request): string {
  const cf = req.headers['cf-connecting-ip'];
  if (typeof cf === 'string' && cf.length > 0) return cf.trim();
  const xff = req.headers['x-forwarded-for'];
  if (typeof xff === 'string' && xff.length > 0) return xff.split(',')[0].trim();
  return req.socket.remoteAddress || 'desconocida';
}

// Pais del cliente segun Cloudflare (gratis, sin llamada externa).
export function getClientCountry(req: Request): string | null {
  const c = req.headers['cf-ipcountry'];
  return typeof c === 'string' && c !== 'XX' && c !== 'T1' ? c : null;
}

function isPrivateIp(ip: string): boolean {
  return (
    ip === '::1' ||
    ip.startsWith('127.') ||
    ip.startsWith('10.') ||
    ip.startsWith('192.168.') ||
    ip.startsWith('::ffff:127.') ||
    ip.startsWith('172.') || // rango docker/privado aproximado
    ip === 'desconocida'
  );
}

// ---- Persistencia -----------------------------------------------------------

function ensureDir(): void {
  try {
    fs.mkdirSync(SECURITY_DIR, { recursive: true });
  } catch {
    /* ignore */
  }
}

function flush(): void {
  if (!dirty) return;
  dirty = false;
  ensureDir();
  const blocked = [...records.values()]
    .filter((r) => r.wasBlocked)
    .sort((a, b) => (a.lastAttempt < b.lastAttempt ? 1 : -1));
  const payload = {
    updatedAt: new Date().toISOString(),
    descripcion:
      'IPs que activaron cooldown o bloqueo en el login. Archivo interno del backend, no expuesto al frontend.',
    total: blocked.length,
    ips: blocked,
  };
  try {
    fs.writeFileSync(STATE_FILE, JSON.stringify(payload, null, 2), 'utf8');
  } catch (e) {
    console.error('No se pudo escribir blocked-ips.json:', e);
  }
}

// Rota el log si supera 10 MB para acotar el uso de disco (conserva un .old).
function maybeRotate(): void {
  eventCount++;
  if (eventCount % 200 !== 0) return;
  try {
    const st = fs.statSync(LOG_FILE);
    if (st.size > 10 * 1024 * 1024) fs.renameSync(LOG_FILE, LOG_FILE + '.old');
  } catch {
    /* ignore */
  }
}

// Registra CUALQUIER evento de login en el archivo, con un nivel que el CLI de
// monitoreo usa para colorear:
//   VIEW=gris  OK=verde  FAIL=amarillo  COOLDOWN=magenta  BAN=rojo
export function logSecurityEvent(
  level: SecLevel,
  ip: string,
  country: string | null,
  userAgent: string | null,
  extra?: { email?: string; attempts?: number; detail?: string }
): void {
  // Evita ruido: no repite la vista de la misma IP en menos de 5 s.
  if (level === 'VIEW') {
    const now = Date.now();
    if (now - (lastViewLog.get(ip) || 0) < 5000) return;
    lastViewLog.set(ip, now);
  }

  const geo = geoCache.get(ip);
  const ubicacion = geo
    ? geo.note || [geo.city, geo.region, geo.country].filter(Boolean).join(', ') || '—'
    : '—';
  const parts = [
    new Date().toISOString(),
    level.padEnd(8),
    `ip=${ip}`,
    `pais=${country || geo?.countryCode || '?'}`,
    `ubicacion=${ubicacion}`,
  ];
  if (extra?.attempts !== undefined) parts.push(`intentos=${extra.attempts}`);
  if (extra?.email) parts.push(`email=${extra.email}`);
  if (extra?.detail) parts.push(extra.detail);
  parts.push(`ua="${(userAgent || '').slice(0, 120)}"`);

  ensureDir();
  fs.appendFile(LOG_FILE, parts.join(' | ') + '\n', () => {});
  maybeRotate();

  // Resuelve geolocalizacion (una vez por IP) para enriquecer lineas futuras.
  if (!geo) void lookupGeo(ip, country);
}

export function initSecurity(): void {
  ensureDir();
  try {
    if (fs.existsSync(STATE_FILE)) {
      const parsed = JSON.parse(fs.readFileSync(STATE_FILE, 'utf8')) as { ips?: IpRecord[] };
      for (const r of parsed.ips || []) records.set(r.ip, r);
      console.log(`Guardia de IP: ${records.size} registro(s) cargado(s) desde disco.`);
    } else {
      // Deja el archivo visible aunque aun no haya bloqueos.
      dirty = true;
      flush();
    }
  } catch (e) {
    console.error('No se pudo cargar el estado de seguridad:', e);
  }
  // Flush periodico para no escribir en cada intento bajo ataque.
  setInterval(flush, 5000).unref();
  // Limpieza de registros viejos que nunca se bloquearon.
  setInterval(() => {
    const now = Date.now();
    for (const [ip, r] of records) {
      if (!r.wasBlocked && !r.blockedUntil && now - r.windowStart > WINDOW_MS) {
        records.delete(ip);
      }
    }
    for (const [ip, ts] of lastViewLog) {
      if (now - ts > 60000) lastViewLog.delete(ip);
    }
  }, WINDOW_MS).unref();
}

// ---- Geolocalizacion (best-effort, cacheada por IP, no bloquea la respuesta) ---

async function lookupGeo(ip: string, country: string | null): Promise<GeoInfo> {
  const cached = geoCache.get(ip);
  if (cached) return cached;
  let geo: GeoInfo;
  if (isPrivateIp(ip)) {
    geo = { note: 'IP local/privada', countryCode: country || undefined };
  } else {
    geo = country ? { countryCode: country } : {};
    try {
      const controller = new AbortController();
      const timeout = setTimeout(() => controller.abort(), 2500);
      const res = await fetch(
        `http://ip-api.com/json/${encodeURIComponent(ip)}?fields=status,country,countryCode,regionName,city,lat,lon,isp,org`,
        { signal: controller.signal }
      );
      clearTimeout(timeout);
      const d = (await res.json()) as Record<string, unknown>;
      if (d.status === 'success') {
        geo = {
          country: d.country as string,
          countryCode: (d.countryCode as string) || country || undefined,
          region: d.regionName as string,
          city: d.city as string,
          lat: d.lat as number,
          lon: d.lon as number,
          isp: d.isp as string,
          org: d.org as string,
        };
      }
    } catch {
      /* best-effort: si falla, nos quedamos con el pais de Cloudflare */
    }
  }
  if (geoCache.size > 10000) geoCache.clear();
  geoCache.set(ip, geo);
  return geo;
}

async function enrichGeo(r: IpRecord): Promise<void> {
  const geo = await lookupGeo(r.ip, r.countryCode);
  r.geo = geo;
  if (!r.countryCode && geo.countryCode) r.countryCode = geo.countryCode;
  dirty = true;
}

// ---- Logica principal -------------------------------------------------------

function newRecord(ip: string, country: string | null, now: number): IpRecord {
  const iso = new Date(now).toISOString();
  return {
    ip,
    countryCode: country,
    geo: null,
    failedAttempts: 0,
    windowStart: now,
    blockedUntil: null,
    level: null,
    wasBlocked: false,
    firstSeen: iso,
    lastAttempt: iso,
    lastUserAgent: null,
  };
}

export interface GuardStatus {
  blocked: boolean;
  retryAfterSeconds?: number;
  level?: 'cooldown' | 'banned';
}

// Se llama al inicio del login: indica si la IP esta actualmente penalizada.
export function evaluate(ip: string): GuardStatus {
  const now = Date.now();
  const r = records.get(ip);
  if (!r) return { blocked: false };
  if (r.permanent) {
    return { blocked: true, retryAfterSeconds: 365 * 24 * 3600, level: 'banned' };
  }
  if (r.blockedUntil && now < r.blockedUntil) {
    return {
      blocked: true,
      retryAfterSeconds: Math.ceil((r.blockedUntil - now) / 1000),
      level: r.level || undefined,
    };
  }
  // El bloqueo expiro: se sirve la penalizacion y se reinicia el conteo.
  if (r.blockedUntil && now >= r.blockedUntil) {
    r.blockedUntil = null;
    r.level = null;
    r.failedAttempts = 0;
    r.windowStart = now;
    dirty = true;
  }
  return { blocked: false };
}

// Registra un intento fallido (credenciales invalidas o intento durante bloqueo)
// y escala la penalizacion si corresponde.
export function recordFailure(ip: string, country: string | null, userAgent: string | null): void {
  const now = Date.now();
  let r = records.get(ip);
  if (!r) {
    r = newRecord(ip, country, now);
    records.set(ip, r);
  }
  // Reinicia la ventana si expiro y no hay bloqueo activo.
  if (!r.blockedUntil && now - r.windowStart > WINDOW_MS) {
    r.failedAttempts = 0;
    r.windowStart = now;
  }
  r.failedAttempts++;
  r.lastAttempt = new Date(now).toISOString();
  if (userAgent) r.lastUserAgent = userAgent;
  if (country && !r.countryCode) r.countryCode = country;

  if (r.failedAttempts > BAN_THRESHOLD) {
    r.blockedUntil = now + BAN_MS;
    if (r.level !== 'banned') {
      r.level = 'banned';
      r.wasBlocked = true;
      void enrichGeo(r);
      logSecurityEvent('BAN', r.ip, r.countryCode, r.lastUserAgent, {
        attempts: r.failedAttempts,
        detail: `bloqueo=${BAN_MS / 3600000}h`,
      });
    }
  } else if (r.failedAttempts >= COOLDOWN_THRESHOLD) {
    if (r.level !== 'banned') {
      r.blockedUntil = now + COOLDOWN_MS;
      if (r.level !== 'cooldown') {
        r.level = 'cooldown';
        r.wasBlocked = true;
        void enrichGeo(r);
        logSecurityEvent('COOLDOWN', r.ip, r.countryCode, r.lastUserAgent, {
          attempts: r.failedAttempts,
          detail: `cooldown=${COOLDOWN_MS / 60000}min`,
        });
      }
    }
  }
  dirty = true;
  flush();
}

// Login exitoso: se limpia el historial de esa IP.
export function recordSuccess(ip: string): void {
  if (records.delete(ip)) dirty = true;
}

// ---- API para la consola de seguridad (puerto local) ------------------------

export interface BlockedView {
  ip: string;
  countryCode: string | null;
  geo: GeoInfo | null;
  failedAttempts: number;
  level: 'cooldown' | 'banned' | null;
  permanent: boolean;
  blockedUntil: number | null;
  active: boolean;
  firstSeen: string;
  lastAttempt: string;
  lastUserAgent: string | null;
}

export function listBlocked(): BlockedView[] {
  const now = Date.now();
  return [...records.values()]
    .filter((r) => r.wasBlocked || r.blockedUntil || r.permanent)
    .map((r) => ({
      ip: r.ip,
      countryCode: r.countryCode,
      geo: r.geo,
      failedAttempts: r.failedAttempts,
      level: r.level,
      permanent: Boolean(r.permanent),
      blockedUntil: r.blockedUntil,
      active: Boolean(r.permanent || (r.blockedUntil && now < r.blockedUntil)),
      firstSeen: r.firstSeen,
      lastAttempt: r.lastAttempt,
      lastUserAgent: r.lastUserAgent,
    }))
    .sort((a, b) => {
      if (a.active !== b.active) return a.active ? -1 : 1;
      return a.lastAttempt < b.lastAttempt ? 1 : -1;
    });
}

// Desbloqueo manual: limpia cualquier penalizacion (cooldown, ban o permanente).
export function unblockIp(ip: string): boolean {
  const r = records.get(ip);
  if (!r) return false;
  r.blockedUntil = null;
  r.level = null;
  r.permanent = false;
  r.failedAttempts = 0;
  r.windowStart = Date.now();
  dirty = true;
  flush();
  logSecurityEvent('OK', ip, r.countryCode, r.lastUserAgent, { detail: 'accion=desbloqueo_manual' });
  return true;
}

// Bloqueo permanente manual (no expira; solo se quita desde la consola).
export function permaBanIp(ip: string, country: string | null = null): void {
  let r = records.get(ip);
  if (!r) {
    r = newRecord(ip, country, Date.now());
    records.set(ip, r);
  }
  r.permanent = true;
  r.level = 'banned';
  r.wasBlocked = true;
  r.blockedUntil = Date.now() + 100 * 365 * 24 * 3600 * 1000;
  dirty = true;
  flush();
  void enrichGeo(r);
  logSecurityEvent('BAN', ip, r.countryCode, r.lastUserAgent, { detail: 'accion=bloqueo_permanente' });
}

// Ultimas N lineas del log para la consola.
export function readRecentEvents(limit: number): string[] {
  try {
    const content = fs.readFileSync(LOG_FILE, 'utf8');
    return content.split('\n').filter(Boolean).slice(-limit);
  } catch {
    return [];
  }
}

import { Request, Response, NextFunction } from 'express';
import crypto from 'crypto';
import jwt from 'jsonwebtoken';
import bcrypt from 'bcryptjs';
import { pool } from './db';
import {
  getClientIp,
  getClientCountry,
  evaluate,
  recordFailure,
  recordSuccess,
  logSecurityEvent,
} from './security/ipGuard';

// Sin fallback estatico: si JWT_SECRET falta, se genera uno aleatorio por
// proceso (las sesiones no sobreviven reinicios, pero nunca hay secreto debil).
export const JWT_SECRET = process.env.JWT_SECRET || crypto.randomBytes(32).toString('hex');
if (!process.env.JWT_SECRET) {
  console.warn('JWT_SECRET no definido en el entorno; se genero uno efimero para este proceso.');
}

// Caducidad de sesion configurable (por defecto 12 h). La sesion del admin
// expira; el bot y el webhook no dependen de este token, asi que siguen
// funcionando aunque la sesion del panel caduque.
const JWT_EXPIRES_IN = process.env.JWT_EXPIRES_IN || '12h';

// Registra que alguien abrio la vista de login (evento gris). Endpoint publico,
// sin credenciales; solo deja rastro de la IP que llego a la pantalla.
export function loginVisit(req: Request, res: Response): void {
  logSecurityEvent('VIEW', getClientIp(req), getClientCountry(req), (req.headers['user-agent'] as string) || null);
  res.status(204).end();
}

export async function login(req: Request, res: Response): Promise<void> {
  const ip = getClientIp(req);
  const country = getClientCountry(req);
  const userAgent = (req.headers['user-agent'] as string) || null;
  const emailAttempt = typeof req.body?.email === 'string' ? (req.body.email as string) : undefined;

  const status = evaluate(ip);
  if (status.blocked) {
    // Un intento durante el bloqueo cuenta como abuso continuado (puede escalar
    // de cooldown a bloqueo de 24 h) pero nunca se procesan credenciales.
    logSecurityEvent('FAIL', ip, country, userAgent, { email: emailAttempt, detail: 'motivo=bloqueado' });
    recordFailure(ip, country, userAgent);
    if (status.retryAfterSeconds) res.setHeader('Retry-After', String(status.retryAfterSeconds));
    const minutos = Math.ceil((status.retryAfterSeconds || 0) / 60);
    res.status(429).json({
      error:
        status.level === 'banned'
          ? `IP bloqueada temporalmente por seguridad. Intenta de nuevo en ~${minutos} minutos.`
          : `Demasiados intentos fallidos. Espera ~${minutos} minutos antes de reintentar.`,
    });
    return;
  }

  const { email, password } = req.body as { email?: string; password?: string };
  if (!email || !password || typeof email !== 'string' || typeof password !== 'string') {
    logSecurityEvent('FAIL', ip, country, userAgent, { email: emailAttempt, detail: 'motivo=datos_incompletos' });
    res.status(400).json({ error: 'Email y contrasena requeridos' });
    return;
  }
  const { rows } = await pool.query('SELECT * FROM users WHERE email = $1', [email]);
  if (rows.length === 0) {
    logSecurityEvent('FAIL', ip, country, userAgent, { email, detail: 'motivo=credenciales' });
    recordFailure(ip, country, userAgent);
    res.status(401).json({ error: 'Credenciales invalidas' });
    return;
  }
  const ok = await bcrypt.compare(password, rows[0].password_hash);
  if (!ok) {
    logSecurityEvent('FAIL', ip, country, userAgent, { email, detail: 'motivo=credenciales' });
    recordFailure(ip, country, userAgent);
    res.status(401).json({ error: 'Credenciales invalidas' });
    return;
  }
  recordSuccess(ip);
  logSecurityEvent('OK', ip, country, userAgent, { email });
  const token = jwt.sign({ sub: rows[0].id, email }, JWT_SECRET, {
    expiresIn: JWT_EXPIRES_IN,
  } as jwt.SignOptions);
  res.json({ token, email });
}

export function requireAuth(req: Request, res: Response, next: NextFunction): void {
  const header = req.headers.authorization || '';
  const token = header.startsWith('Bearer ') ? header.slice(7) : '';
  if (!token) {
    res.status(401).json({ error: 'No autorizado' });
    return;
  }
  try {
    jwt.verify(token, JWT_SECRET);
    next();
  } catch {
    res.status(401).json({ error: 'Token invalido o expirado' });
  }
}

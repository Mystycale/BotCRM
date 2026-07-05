import { Request, Response, NextFunction } from 'express';
import jwt from 'jsonwebtoken';
import bcrypt from 'bcryptjs';
import { pool } from './db';

const JWT_SECRET = process.env.JWT_SECRET || 'dev';

export async function login(req: Request, res: Response): Promise<void> {
  const { email, password } = req.body as { email?: string; password?: string };
  if (!email || !password) {
    res.status(400).json({ error: 'Email y contrasena requeridos' });
    return;
  }
  const { rows } = await pool.query('SELECT * FROM users WHERE email = $1', [email]);
  if (rows.length === 0) {
    res.status(401).json({ error: 'Credenciales invalidas' });
    return;
  }
  const ok = await bcrypt.compare(password, rows[0].password_hash);
  if (!ok) {
    res.status(401).json({ error: 'Credenciales invalidas' });
    return;
  }
  const token = jwt.sign({ sub: rows[0].id, email }, JWT_SECRET, { expiresIn: '7d' });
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

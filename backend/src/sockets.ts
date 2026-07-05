import { Server } from 'socket.io';
import jwt from 'jsonwebtoken';
import { JWT_SECRET } from './auth';

let io: Server | null = null;

export function setIo(server: Server): void {
  io = server;
  io.use((socket, next) => {
    const token = socket.handshake.auth?.token as string | undefined;
    if (!token) return next(new Error('no token'));
    try {
      jwt.verify(token, JWT_SECRET);
      next();
    } catch {
      next(new Error('token invalido'));
    }
  });
}

export function emit(event: string, payload: unknown): void {
  if (io) io.emit(event, payload);
}

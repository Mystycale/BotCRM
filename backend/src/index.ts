import 'dotenv/config';
import express, { Request, Response, NextFunction } from 'express';
import http from 'http';
import { Server } from 'socket.io';
import { migrate, seedAdmin } from './db';
import { setIo } from './sockets';
import { webhookRouter } from './routes/webhook';
import { apiRouter } from './routes/api';
import { publicApiRouter } from './routes/publicApi';
import { startResumeWorker } from './services/pause';
import { startTelegramWorker } from './services/conversation';
import { initSecurity } from './security/ipGuard';
import { startSecurityPanel } from './security/panel';
import { ensureDefaultProvider } from './services/aiProviders';

async function main(): Promise<void> {
  await migrate();
  await seedAdmin();
  await ensureDefaultProvider();
  initSecurity();
  startSecurityPanel();

  const app = express();
  // Detras de nginx/cloudflared: habilita la lectura de cabeceras de proxy.
  app.set('trust proxy', true);
  app.disable('x-powered-by');
  app.use((_req, res, next) => {
    res.setHeader('X-Content-Type-Options', 'nosniff');
    res.setHeader('X-Frame-Options', 'DENY');
    res.setHeader('Referrer-Policy', 'no-referrer');
    next();
  });
  // Se captura el body crudo para validar la firma HMAC de Meta.
  app.use(
    express.json({
      limit: '5mb',
      verify: (req, _res, buf) => {
        (req as Request & { rawBody?: Buffer }).rawBody = buf;
      },
    })
  );

  app.get('/health', (_req, res) => {
    res.json({ ok: true, service: 'botcrm-backend', ts: new Date().toISOString() });
  });

  app.use('/webhook', webhookRouter);
  app.use('/api', apiRouter);
  // API publica para integraciones externas (tokens propios, CORS abierto,
  // rate-limit por token). Aislada del /api administrativo.
  app.use('/v1', publicApiRouter);

  // Manejador de errores: nunca filtra stack traces al cliente.
  app.use((err: Error, _req: Request, res: Response, _next: NextFunction) => {
    console.error('Error no capturado en request:', err);
    if (!res.headersSent) res.status(500).json({ error: 'Error interno del servidor' });
  });

  const server = http.createServer(app);
  const io = new Server(server, { cors: { origin: '*' } });
  setIo(io);

  startResumeWorker();
  // Canal Telegram: sondea mensajes por long-polling (se apaga desde Ajustes).
  startTelegramWorker();

  const port = Number(process.env.BACKEND_PORT || 3000);
  server.listen(port, () => {
    console.log(`BotCRM backend escuchando en puerto ${port}`);
  });
}

// Red de seguridad: una promesa rechazada sin capturar (p. ej. un input
// inesperado en un handler async) no debe tumbar el servicio completo.
process.on('unhandledRejection', (reason) => {
  console.error('unhandledRejection:', reason);
});
process.on('uncaughtException', (err) => {
  console.error('uncaughtException:', err);
});

main().catch((e) => {
  console.error('Error fatal al iniciar:', e);
  process.exit(1);
});

import 'dotenv/config';
import express, { Request } from 'express';
import http from 'http';
import { Server } from 'socket.io';
import { migrate, seedAdmin } from './db';
import { setIo } from './sockets';
import { webhookRouter } from './routes/webhook';
import { apiRouter } from './routes/api';
import { startResumeWorker } from './services/pause';

async function main(): Promise<void> {
  await migrate();
  await seedAdmin();

  const app = express();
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

  const server = http.createServer(app);
  const io = new Server(server, { cors: { origin: '*' } });
  setIo(io);

  startResumeWorker();

  const port = Number(process.env.BACKEND_PORT || 3000);
  server.listen(port, () => {
    console.log(`BotCRM backend escuchando en puerto ${port}`);
  });
}

main().catch((e) => {
  console.error('Error fatal al iniciar:', e);
  process.exit(1);
});

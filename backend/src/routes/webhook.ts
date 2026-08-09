import { Router, Request, Response } from 'express';
import { getSetting, isChannelEnabled } from '../settings';
import { verifySignature } from '../services/whatsapp';
import { handleIncomingMessage } from '../services/conversation';
import { logEvent } from '../events';

export const webhookRouter = Router();

// Verificacion inicial del webhook (GET con hub.challenge) que hace Meta al guardarlo.
webhookRouter.get('/whatsapp', async (req: Request, res: Response) => {
  const mode = req.query['hub.mode'];
  const token = req.query['hub.verify_token'];
  const challenge = req.query['hub.challenge'];
  const expected = await getSetting('whatsapp_webhook_verify_token');
  if (mode === 'subscribe' && token && token === expected) {
    console.log('Webhook verificado por Meta');
    res.status(200).send(challenge);
  } else {
    res.sendStatus(403);
  }
});

// Recepcion de eventos (mensajes entrantes, estados, etc.).
webhookRouter.post('/whatsapp', async (req: Request, res: Response) => {
  const rawBody = (req as Request & { rawBody?: Buffer }).rawBody;
  const valid = await verifySignature(rawBody || Buffer.from(''), req.headers['x-hub-signature-256'] as string | undefined);
  if (!valid) {
    await logEvent('webhook', 'error', 'Firma invalida en webhook entrante');
    res.sendStatus(401);
    return;
  }

  // Responder 200 de inmediato: Meta reintenta si tardamos.
  res.sendStatus(200);

  // Canal WhatsApp apagado desde Ajustes: no se recibe ni procesa nada.
  if (!(await isChannelEnabled('whatsapp'))) {
    await logEvent('webhook', 'skip', 'Canal WhatsApp desactivado; mensaje entrante ignorado');
    return;
  }

  try {
    const body = req.body as {
      entry?: { changes?: { field: string; value: Record<string, unknown> }[] }[];
    };
    for (const entry of body.entry || []) {
      for (const change of entry.changes || []) {
        if (change.field !== 'messages') continue;
        const value = change.value as {
          contacts?: { wa_id: string; profile?: { name?: string } }[];
          messages?: Record<string, unknown>[];
        };
        const profileName = value.contacts?.[0]?.profile?.name || null;
        for (const m of value.messages || []) {
          const type = m.type as string;
          const audio = m.audio as { id?: string; mime_type?: string } | undefined;
          const text = m.text as { body?: string } | undefined;
          await logEvent('webhook', 'ok', `Mensaje ${type} recibido de ${m.from}`);
          await handleIncomingMessage({
            waMessageId: m.id as string,
            from: m.from as string,
            profileName,
            type,
            text: text?.body || null,
            mediaId: audio?.id || null,
            mimeType: audio?.mime_type || null,
          });
        }
      }
    }
  } catch (e) {
    console.error('Error procesando webhook:', e);
    await logEvent('webhook', 'error', (e as Error).message);
  }
});

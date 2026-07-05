import crypto from 'crypto';
import { getSetting } from '../settings';

const GRAPH_BASE = 'https://graph.facebook.com/v23.0';

export async function sendText(to: string, body: string): Promise<string | null> {
  const token = await getSetting('whatsapp_access_token');
  const phoneNumberId = await getSetting('whatsapp_phone_number_id');
  if (!token || !phoneNumberId) throw new Error('Credenciales de WhatsApp no configuradas');

  const res = await fetch(`${GRAPH_BASE}/${phoneNumberId}/messages`, {
    method: 'POST',
    headers: {
      Authorization: `Bearer ${token}`,
      'Content-Type': 'application/json',
    },
    body: JSON.stringify({
      messaging_product: 'whatsapp',
      to,
      type: 'text',
      text: { body },
    }),
  });
  if (!res.ok) {
    const err = await res.text();
    throw new Error(`WhatsApp send error ${res.status}: ${err.slice(0, 300)}`);
  }
  const data = (await res.json()) as { messages?: { id: string }[] };
  return data.messages?.[0]?.id || null;
}

export async function downloadMedia(mediaId: string): Promise<{ buffer: Buffer; mimeType: string }> {
  const token = await getSetting('whatsapp_access_token');
  if (!token) throw new Error('Credenciales de WhatsApp no configuradas');

  const metaRes = await fetch(`${GRAPH_BASE}/${mediaId}`, {
    headers: { Authorization: `Bearer ${token}` },
  });
  if (!metaRes.ok) throw new Error(`Error obteniendo media ${metaRes.status}`);
  const meta = (await metaRes.json()) as { url: string; mime_type: string };

  const fileRes = await fetch(meta.url, {
    headers: { Authorization: `Bearer ${token}` },
  });
  if (!fileRes.ok) throw new Error(`Error descargando media ${fileRes.status}`);
  const buffer = Buffer.from(await fileRes.arrayBuffer());
  return { buffer, mimeType: meta.mime_type || 'audio/ogg' };
}

export async function verifySignature(rawBody: Buffer, signatureHeader: string | undefined): Promise<boolean> {
  const appSecret = await getSetting('whatsapp_app_secret');
  if (!appSecret) {
    console.warn('WHATSAPP_APP_SECRET vacio: se omite validacion de firma');
    return true;
  }
  if (!signatureHeader || !signatureHeader.startsWith('sha256=')) return false;
  const expected = crypto.createHmac('sha256', appSecret).update(rawBody).digest('hex');
  const received = signatureHeader.slice('sha256='.length);
  try {
    return crypto.timingSafeEqual(Buffer.from(expected, 'hex'), Buffer.from(received, 'hex'));
  } catch {
    return false;
  }
}

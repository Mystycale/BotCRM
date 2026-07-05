# BotCRM — CRM con agente IA para WhatsApp

CRM que atiende mensajes de WhatsApp con un agente de IA (Groq/Llama), gestiona
clientes potenciales en un Kanban, transcribe notas de voz, permite intervención
humana con pausado automático y muestra un monitor en tiempo real del flujo.

## Stack

| Servicio    | Tecnología                                   |
|-------------|----------------------------------------------|
| backend     | Node.js 20 + Express + TypeScript + Socket.IO |
| frontend    | React + Vite + Tailwind (servido por Nginx)   |
| postgres    | PostgreSQL 16 (volumen persistente `pgdata`)  |
| redis       | Redis 7 + BullMQ (timer de pausa de 2 min)    |
| cloudflared | Cloudflare Tunnel (HTTPS público sin abrir puertos) |

## Arranque

```bash
docker compose up -d --build
```

- CRM: http://localhost:8080 (login con `ADMIN_EMAIL` / `ADMIN_PASSWORD` del `.env`)
- Backend/health: http://localhost:3000/health
- Webhook público: `https://whatsapp.sanvardevs.men/webhook/whatsapp`

## Configurar el webhook en Meta (una sola vez, con el backend corriendo)

1. Meta Developers → tu app → WhatsApp → Configuración.
2. URL de devolución de llamada: `https://whatsapp.sanvardevs.men/webhook/whatsapp`
3. Token de verificación: valor de `WHATSAPP_WEBHOOK_VERIFY_TOKEN` en `.env`
4. Verificar y guardar; suscribirse al campo `messages`.

## Flujo

Mensaje entrante → webhook valida firma HMAC → guarda contacto/oportunidad/mensaje
→ (si es audio: Groq Whisper lo transcribe) → si el bot no está pausado, Groq LLM
genera respuesta con el prompt configurable → se envía por WhatsApp → resumen de
la oportunidad se regenera con IA. Todo se emite en vivo al CRM vía Socket.IO.

### Human-in-the-loop

- Pausa manual por contacto desde el chat o la ficha del cliente.
- Al escribir manualmente desde el CRM, el bot se pausa y se reactiva solo tras
  2 minutos sin nuevos mensajes humanos (sin avisar al cliente).

### Proyectos

- Solo el admin crea/edita proyectos (kanban: Pendiente → En desarrollo →
  En revisión → Finalizado / Cancelado), con cliente (droplist con teléfono),
  campos personalizados clave/valor y descripción libre.
- El bot tiene herramientas de **solo lectura** (`consultar_proyectos`,
  `consultar_llamadas_agendadas`); el `contact_id` se inyecta server-side con
  el contacto que escribe, por lo que un cliente nunca puede consultar
  proyectos ni citas de otra persona.

### Calendario de llamadas

- El bot puede agendar llamadas automáticamente vía tool-calling
  (`agendar_llamada`) cuando el cliente lo pide y confirma día/hora en la
  conversación. La zona horaria se controla con `TIMEZONE` (por defecto
  `America/Santo_Domingo`).
- La sección **Calendario** muestra vista mensual + próximas llamadas, y
  permite crear/editar/cancelar citas manualmente (las del bot llevan 🤖).

## Ajustes

La sección **Ajustes** del CRM edita credenciales de Meta/Groq y el prompt del
agente. Los cambios se guardan en la tabla `settings` (fuente de verdad en
runtime) y se sincronizan al `.env` montado en el contenedor.

## Migración a VPS

1. `docker compose down`
2. Backup: `docker exec botcrm-postgres-1 pg_dump -U botcrm botcrm > backup.sql`
3. Copiar repo + `.env` al VPS, `docker compose up -d --build`, restaurar backup.
4. El túnel de Cloudflare usa el mismo token: la URL del webhook no cambia y no
   hay que tocar nada en Meta.

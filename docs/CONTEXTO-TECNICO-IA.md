# Contexto técnico de BotCRM — para sesiones de IA

> Este documento es para dárselo a **otra sesión de IA/asistente de código** que vaya a
> trabajar sobre este repositorio. Contiene arquitectura, decisiones de diseño, invariantes
> de seguridad y el patrón a seguir para extender el sistema **sin romper nada existente**.
> No contiene credenciales reales (viven solo en `.env`, que no está en git).

---

## 1. Qué es este proyecto

**BotCRM**: un CRM propio para una empresa de servicios tecnológicos (Sanvar Devs) que:

- Recibe y responde mensajes por **tres canales**, todos contra el **mismo pipeline** de IA:
  **WhatsApp** (Meta Cloud API, vía webhook), **chat web** (widget/API pública embebible `/v1`)
  y **Telegram** (bot por long-polling). El agente de IA (proveedor configurable: Groq/Llama por
  defecto) conversa con clientes potenciales, ofrece el catálogo de servicios/productos/combos,
  agenda llamadas, transcribe notas de voz y captura datos del cliente. Cada conversación queda
  marcada con su canal de origen (`contacts.channel`).
- Cada canal se puede **encender/apagar** desde Ajustes → *Canales de mensajería*. Un canal
  apagado **no recibe ni envía** por su API (pensado, p. ej., para apagar WhatsApp —que cobra
  por mensaje— y operar solo con Telegram, que es gratis). Ver §5, subsección de Canales.
- Guarda cada conversación como una **oportunidad** en un **Kanban** (Nuevo → En conversación
  → Ganado/Perdido). Un mismo cliente puede tener varias oportunidades a lo largo del tiempo
  (una nueva se crea automáticamente si todas las anteriores están cerradas).
- Permite **intervención humana**: el admin puede pausar el bot por contacto, o simplemente
  escribir manualmente (lo que pausa el bot 2 minutos, reanudándose solo y en silencio).
- Tiene módulos de **Calendario** (citas, agendables por el bot o manualmente), **Proyectos**
  (gestión de trabajos por cliente, con kanban propio, solo lectura para el bot), **Stock**
  (servicios/productos/combos con precios y disponibilidad, solo lectura para el bot).
- Tiene una sección de **Ajustes** donde el admin activa/desactiva módulos completos y
  configura el permiso del bot sobre cada uno (ninguno / solo lectura / lectura y escritura),
  edita credenciales (se sincronizan al `.env`) y el system prompt del agente.
- Tiene un **Monitor** en tiempo real (estilo n8n de solo lectura) que muestra los nodos del
  flujo (Webhook, Whisper, LLM, WhatsApp Out, Telegram In/Out, API Web, DB, Resumen, Pausa,
  Calendario, Proyectos, Guardia, Stock) iluminándose según pasan eventos, vía WebSocket.
- Tiene una **guardia anti prompt-injection**: un clasificador con un modelo Groq pequeño
  detecta manipulación del bot o uso fuera del negocio; a los 2 strikes, el bot se desactiva
  permanentemente para ese contacto (visible en el CRM).
- Tiene **hardening de seguridad de login**: JWT con expiración, rate-limiting escalonado por
  IP (cooldown → baneo), geolocalización de intentos, y una **consola de seguridad web
  independiente** en el puerto 5000 (solo local) para ver eventos y gestionar bloqueos.

Todo corre en **Docker Compose**, con PostgreSQL persistente, expuesto a internet vía
**Cloudflare Tunnel** (dominio `sanvardevs.men`) solo para el webhook de WhatsApp y la API
pública `/v1`. **Telegram no necesita exposición pública**: usa long-polling saliente, así que
funciona igual en local y en VPS sin abrir ninguna URL entrante.

---

## 2. Stack tecnológico

| Capa | Tecnología | Notas |
|---|---|---|
| Backend | Node.js 20 + Express + TypeScript | Compilado con `tsc`, corre como JS puro en el contenedor |
| Frontend | React 18 + Vite + TailwindCSS | Build estático servido por Nginx |
| Base de datos | PostgreSQL 16 | Volumen Docker `pgdata`, migraciones aditivas simples en `db.ts` |
| Cola / timers | Redis 7 + BullMQ | Usado solo para el timer de auto-reanudación de 2 min |
| Tiempo real | Socket.IO | Backend emite eventos; frontend los consume para actualizar UI sin refrescar |
| IA (chat) | Proveedor compatible con OpenAI, configurable (Groq/Llama por defecto; también NVIDIA, OpenAI, OpenRouter…) | Con **tool calling**. Se elige proveedor+modelo por uso (chat/transcripción/guardia) en Ajustes; ver `services/aiProviders.ts` |
| IA (transcripción) | Proveedor configurable — `whisper-large-v3-turbo` por defecto | Para notas de voz (WhatsApp y Telegram) |
| IA (guardia) | Proveedor configurable — `llama-3.1-8b-instant` por defecto | Modelo chico/rápido, clasificador anti-injection |
| Canal WhatsApp | Meta WhatsApp Cloud API (webhook) | Entrante por `/webhook/whatsapp`, saliente por Graph API |
| Canal Telegram | Telegram Bot API (long-polling) | `services/telegram.ts` + worker en `conversation.ts`; sin webhook ni URL pública |
| Canal web | Widget JS + API pública `/v1` | `routes/publicApi.ts`, tokens propios, CORS abierto |
| Túnel público | Cloudflare Tunnel (`cloudflared`) | Único punto de entrada público; nada abre puertos directo |
| Reverse proxy interno | Nginx (dentro del contenedor `frontend`) | Sirve el build de React y proxea `/api` y `/socket.io` al backend |

No hay ORM: todas las queries son SQL crudo con `pg` (`Pool.query`), **siempre parametrizado**
(`$1, $2...`). No hay ninguna concatenación de input de usuario en SQL en todo el proyecto.

---

## 3. Estructura de directorios

```
BotCRM/
├── docker-compose.yml          # 5 servicios: postgres, redis, backend, frontend, cloudflared
├── .env                        # Secretos reales (NO está en git)
├── .env.example                # Plantilla sin valores
├── backend/
│   ├── Dockerfile              # Multi-stage: build TS -> runtime node:20-alpine
│   ├── security/                # Carpeta MONTADA como volumen (persiste en host)
│   │   ├── README.md            # Documentacion de la carpeta (SI esta en git)
│   │   ├── monitor.ps1          # CLI Windows para tail -f del log coloreado
│   │   ├── monitor.sh           # CLI Linux/macOS equivalente
│   │   ├── blocked-ips.json     # Generado en runtime (gitignored)
│   │   └── security-events.log  # Generado en runtime (gitignored)
│   └── src/
│       ├── index.ts             # Entry point: Express app, middlewares globales, Socket.IO, arranque
│       ├── db.ts                # Pool de Postgres + SCHEMA (CREATE TABLE IF NOT EXISTS) + migrate()
│       ├── sockets.ts           # Singleton de Socket.IO Server + auth JWT en el handshake
│       ├── events.ts            # logEvent(): inserta en module_events y emite 'module:event' (alimenta el Monitor)
│       ├── auth.ts              # login(), loginVisit(), requireAuth() middleware, JWT_SECRET
│       ├── settings.ts          # getSetting/saveSettings, EDITABLE_KEYS, modules_config, channels_config, botPermission(), isChannelEnabled()
│       ├── routes/
│       │   ├── webhook.ts       # GET (verify) y POST (mensajes entrantes) del webhook de Meta
│       │   ├── publicApi.ts     # API pública /v1 (canal web): tokens propios, CORS, rate-limit por token
│       │   ├── widgetScript.ts  # WIDGET_JS: widget embebible (Shadow DOM) servido por /v1/widget.js
│       │   └── api.ts           # Todas las rutas /api/* protegidas por requireAuth (excepto login/visit)
│       ├── services/
│       │   ├── whatsapp.ts      # Transporte WhatsApp: sendText, downloadMedia, verifySignature (HMAC del webhook)
│       │   ├── telegram.ts      # Transporte Telegram: sendTelegramText, getUpdates (long-polling), descarga/transcripción de voz
│       │   ├── groq.ts          # chatWithTools() (tool-calling), transcribeAudio() — resuelven proveedor vía aiProviders
│       │   ├── aiProviders.ts   # Multi-proveedor de IA: CRUD + asignación proveedor/modelo por uso (chat/whisper/guard)
│       │   ├── conversation.ts  # ORQUESTADOR: generateReply() (motor común) + entradas por canal + worker Telegram (ver §5)
│       │   ├── apiTokens.ts     # Tokens de la API pública: hash, verificación, rate-limit, contadores de uso
│       │   ├── pause.ts         # Pausa manual/automática, timer de 2 min via BullMQ, strikes de seguridad
│       │   ├── summary.ts       # Regenera el resumen IA de una oportunidad
│       │   ├── calendar.ts      # Tool agendar_llamada, deteccion de citas duplicadas
│       │   ├── projects.ts      # Tools de proyectos/agenda (solo lectura), buildClientContext()
│       │   ├── contacts.ts      # Tool actualizar_datos_cliente (lectura+escritura), buildContactDataLines()
│       │   ├── stock.ts         # buildCatalogContext() — inyecta servicios/productos/combos vigentes
│       │   └── guard.ts         # classifyMessage() — clasificador anti prompt-injection
│       └── security/
│           ├── ipGuard.ts       # Rate-limit escalonado, geo, persistencia, listBlocked/unblockIp/permaBanIp
│           └── panel.ts         # App Express independiente (puerto 5000) — consola de seguridad HTML+JS inline
├── frontend/
│   ├── Dockerfile               # Multi-stage: build Vite -> nginx:alpine
│   ├── nginx.conf               # Sirve /dist, proxea /api y /socket.io a backend:3000, pasa cabeceras CF
│   └── src/
│       ├── main.jsx, App.jsx    # Router (react-router-dom), rutas protegidas por JWT en localStorage
│       ├── api.js                # Cliente fetch fino con manejo de 401 -> logout
│       ├── socket.js             # Cliente Socket.IO (auth: token)
│       ├── modules.js            # Catalogo de modulos + canales (CHANNELS/CHANNEL_META) + parsers (espejo del backend)
│       ├── components/
│       │   ├── Layout.jsx        # Sidebar dinamico (oculta modulos desactivados) + redirect guard
│       │   ├── ChatPanel.jsx     # Vista de chat compartida por /chat/:id y Conversaciones (badge por canal)
│       │   └── FieldsEditor.jsx  # Editor generico de pares clave/valor (usado en Contactos y Proyectos)
│       └── pages/
│           ├── Login.jsx, Kanban.jsx, Chat.jsx, Conversations.jsx, Contacts.jsx, ContactDetail.jsx,
│           │   Calendar.jsx, Projects.jsx, Stock.jsx, Dashboard.jsx, Settings.jsx
└── docs/
    ├── Guia-Operativa-BotCRM.pdf     # Manual para el dueño del proyecto (no tecnico)
    ├── build_guide_pdf.py            # Script que genera el PDF de arriba (reportlab)
    └── CONTEXTO-TECNICO-IA.md        # Este archivo
```

---

## 4. Modelo de datos (schema completo, `backend/src/db.ts`)

| Tabla | Campos clave | Notas |
|---|---|---|
| `contacts` | `id, wa_id (UNIQUE), name, email, company, notes, custom_fields (JSONB), channel, created_at` | `wa_id` = identificador **inmutable** del contacto según su canal: el teléfono en WhatsApp, `web:<visitorId>` en web, `tg:<chatId>` en Telegram. `channel ∈ (whatsapp, web, telegram)` (CHECK). `notes` es **solo para el humano**, nunca se expone al bot. |
| `opportunities` | `id, contact_id FK, stage (nuevo/en_conversacion/ganado/perdido), summary, created_at, closed_at` | Un contacto puede tener varias; solo se reusa una si está `nuevo`/`en_conversacion`. |
| `messages` | `id, opportunity_id FK, direction (in/out), sender (cliente/bot/humano), type, content, transcription, wa_message_id, created_at` | `wa_message_id` **deduplica** reintentos: el id de Meta en WhatsApp, `tg:<chat>:<msg>` en Telegram, `null` en web. |
| `bot_status` | `contact_id PK/FK, is_paused, paused_reason, last_human_message_at, injection_attempts` | `paused_reason`: `'manual' \| 'humano_escribiendo' \| 'seguridad' \| null`. |
| `settings` | `key PK, value` | Key/value genérico; ver `EDITABLE_KEYS` en `settings.ts`. |
| `users` | `id, email UNIQUE, password_hash, created_at` | Un solo admin, sembrado desde `ADMIN_EMAIL`/`ADMIN_PASSWORD` del `.env` en el primer arranque (`seedAdmin()`). |
| `appointments` | `id, contact_id FK, opportunity_id FK?, title, notes, scheduled_at, duration_minutes, status (agendada/completada/cancelada), created_by (bot/humano), created_at` | |
| `projects` | `id, contact_id FK, name, description, status (pendiente/en_desarrollo/en_revision/finalizado/cancelado), custom_fields (JSONB), created_at, updated_at, finished_at` | Solo el admin escribe; el bot solo lee. |
| `stock_items` | `id, kind (servicio/producto), name, description, price, stock_qty, discount, active, created_at, updated_at` | `stock_qty` solo aplica a `producto`. |
| `combos` | `id, name, description, price, limited_time, expires_at, active, created_at, updated_at` | Si `limited_time=true`, requiere `expires_at`. |
| `combo_items` | `combo_id FK, item_id FK -> stock_items, quantity` | PK compuesta. |
| `module_events` | `id, module, status (ok/error/skip), detail, created_at` | Alimenta el Monitor en tiempo real. |

Migraciones: el proyecto **no usa un sistema de migraciones formal** (no hay Knex/Prisma). En
`db.ts`, `migrate()` corre el `SCHEMA` completo con `CREATE TABLE IF NOT EXISTS` y luego una
lista de `ALTER TABLE ... ADD COLUMN IF NOT EXISTS` para cambios posteriores al esquema
inicial. **Si agregás una columna nueva a una tabla existente, tenés que agregar su propio
`ALTER TABLE IF NOT EXISTS` en `migrate()`** — si solo la agregás al `CREATE TABLE`, las bases
de datos ya creadas no la van a tener. Lo mismo aplica a **constraints**: al ampliar el CHECK de
`contacts.channel` (para admitir `telegram`) se hace en `migrate()` con
`ALTER TABLE ... DROP CONSTRAINT IF EXISTS contacts_channel_check` seguido de un `ADD CONSTRAINT`
con la lista nueva — idempotente en cada arranque, porque un `CREATE TABLE IF NOT EXISTS` no
altera una tabla que ya existe.

---

## 5. Flujo de un mensaje entrante (el corazón del sistema)

Archivo: `backend/src/services/conversation.ts`. El **motor común** de todos los canales es
`generateReply(contact, opp, texto)`: hace el chequeo de pausa, la guardia anti-injection, arma
el contexto/tools por permisos y corre el loop de tool-calling. **No envía** la respuesta: cada
canal decide cómo entregarla. Abajo se describe el flujo de **WhatsApp** (el canónico); los
otros canales entran al mismo motor por puntos de entrada distintos (ver la subsección *Canales*
más abajo).

1. **Webhook** (`routes/webhook.ts`) recibe el POST de Meta, valida la firma HMAC
   (`X-Hub-Signature-256` con `WHATSAPP_APP_SECRET`, usando `crypto.timingSafeEqual`),
   responde `200` inmediatamente, y procesa async.
2. Se deduplica por `wa_message_id` (Meta reintenta webhooks).
3. Se hace `upsertContact()` y `findOrCreateOpportunity()` (busca una oportunidad abierta del
   contacto; si no hay, crea una nueva — así funciona el "cliente recompra" sin mezclar
   conversaciones).
4. Si es audio: se descarga de la Media API de Meta y se transcribe con Groq Whisper.
5. Se guarda el mensaje entrante, se emite por WebSocket.
6. **Chequeo de pausa** (`getBotStatus`): si está pausado, no se llama a la IA, se sale
   temprano (pero se sigue regenerando el resumen).
7. **Guardia anti-injection** (`classifyMessage`): si el mensaje es sospechoso, se registra un
   strike (`registerSuspiciousAttempt`); al 2do strike el bot se pausa con
   `paused_reason='seguridad'` y no se responde más a ese contacto hasta que el admin lo
   reactive manualmente (lo cual también resetea los strikes).
8. **Construcción del contexto del LLM** — este es el patrón más importante del proyecto:
   - Se lee `modules_config` (`getModulesConfig()` + `botPermission()`) para saber qué
     **tools** ofrecerle al modelo y qué **contexto** inyectarle, según el permiso configurado
     en Ajustes para cada módulo (`calendar`, `projects`, `stock`, `contacts`).
   - **Contexto (no depende de que el modelo llame una tool):** se arma un bloque de texto
     con los proyectos, citas pendientes y datos del contacto, y se **inyecta directamente en
     el system prompt** en cada mensaje (`buildClientContext()` en `projects.ts`,
     `buildCatalogContext()` en `stock.ts`). Esto se hizo así **a propósito** después de un
     bug real: con Llama, depender de que el modelo decida invocar una tool de consulta no es
     confiable — a veces no la llama y responde sin la info aunque exista. Inyectar el
     contexto siempre garantiza que el bot lo vea.
   - **Tools (para acciones que modifican estado):** `agendar_llamada`, `consultar_proyectos`,
     `consultar_llamadas_agendadas`, `actualizar_datos_cliente`. Se arman condicionalmente
     según permisos (ver `tools: ToolDefinition[]` en `conversation.ts`).
9. Se llama a `chatWithTools()` (Groq), y si el modelo pide ejecutar una tool, se resuelve
   localmente y se le devuelve el resultado (loop de hasta 3 iteraciones) antes de tomar la
   respuesta final de texto.
10. Los pasos 6–11 corren dentro de un **turno con debounce**: el mensaje entrante se guarda y
    se agenda (`scheduleAgentReply`); ~2 s después `flushAgentReply` llama a `generateReply` y
    entrega la respuesta por el transporte del canal (`deliverReply`: `sendText` en WhatsApp,
    `sendTelegramText` en Telegram, nada en web). Se guarda, y si la oportunidad estaba en
    `nuevo` pasa a `en_conversacion`.
11. Se dispara (fire-and-forget) `regenerateSummary()`: otra llamada a Groq que resume la
    conversación completa en un párrafo, guardado en `opportunities.summary`.

### Invariante de seguridad crítico: el `contact_id` nunca viene del modelo

En **ninguna** de las tools (`agendar_llamada`, `consultar_proyectos`,
`consultar_llamadas_agendadas`, `actualizar_datos_cliente`) el LLM puede especificar de
*qué contacto* quiere datos. El backend siempre usa el `contact.id` de la conversación actual
(inyectado en el código, no en los argumentos de la tool). Esto es lo que garantiza que un
cliente **nunca** pueda leer o escribir datos de otro cliente, sin importar qué tan bien
"convenza" al modelo con prompt injection. **Si agregás una tool nueva, respetá este patrón.**

### Canales de mensajería (WhatsApp / Web / Telegram) y su on/off

Los tres canales comparten `generateReply()` y difieren solo en cómo **entran** los mensajes y
cómo **salen** las respuestas. La marca del canal vive en `contacts.channel` y el identificador
del contacto (`wa_id`) es el teléfono (WhatsApp), `web:<visitorId>` (web) o `tg:<chatId>`
(Telegram).

- **WhatsApp** — entra por el webhook de Meta (`routes/webhook.ts` → `handleIncomingMessage`).
  Sale por la Graph API (`whatsapp.ts` `sendText`). Usa **debounce**.
- **Telegram** — entra por **long-polling**: `startTelegramWorker()` (arrancado en `index.ts`)
  mantiene un `getUpdates` abierto (`services/telegram.ts`) y cada mensaje va a
  `handleTelegramMessage`. Sale por `sendTelegramText`. Usa **debounce** y transcribe notas de
  voz igual que WhatsApp. **No usa webhook** ni URL pública: el worker primero hace
  `deleteWebhook` para garantizar el long-polling y avanza el `offset` por update; la
  deduplicación reusa `wa_message_id` con la forma `tg:<chat>:<msg>`.
- **Web** — entra por la API pública `POST /v1/chat/messages` (`routes/publicApi.ts` →
  `handleWebMessage`), que devuelve la respuesta del bot en el **mismo HTTP response** (no hay
  envío saliente; el widget lee también los mensajes del asesor humano por polling con
  `GET /v1/chat/messages`). **No usa debounce** (es petición/respuesta sincrónica).

**Debounce** (`DEBOUNCE_MS`, default 2000 ms, compartido por WhatsApp y Telegram): tras cada
mensaje se espera una ventana corta; si llega otro del mismo contacto, el timer se reinicia y el
bot responde **una sola vez** con todo junto. Vive en memoria (`pendingTurns` Map por
`contact.id`); un reinicio dentro de la ventana pierde ese turno (el mensaje queda guardado). El
envío final se despacha por canal en `deliverReply()` desde `flushAgentReply`.

**On/off por canal** (Ajustes → *Canales de mensajería*):
- Fuente de verdad: `settings.channels_config` (JSON en la tabla `settings`, **solo DB** — igual
  que `modules_config`; **no** se escribe al `.env`). Estructura:
  `{ whatsapp:{enabled}, web:{enabled}, telegram:{enabled} }`. Helper: `isChannelEnabled(id)` en
  `settings.ts` (activo salvo `enabled:false` explícito). Espejo en el frontend:
  `CHANNELS`/`parseChannelsConfig`/`CHANNEL_META` en `modules.js`.
- Un canal **apagado no recibe ni envía**: WhatsApp ignora el webhook entrante (responde 200 y
  no procesa) y bloquea el envío manual; el worker de Telegram deja de sondear; la API web
  responde `403`. Además, `flushAgentReply` reverifica el interruptor antes de enviar (por si el
  canal se apagó durante la ventana de debounce). El token del bot de Telegram se guarda en
  `settings.telegram_bot_token` (→ `.env` `TELEGRAM_BOT_TOKEN`) y es editable en la misma sección.

---

## 6. Sistema de permisos por módulo (Ajustes → Módulos)

- `settings.modules_config` (JSON en la tabla `settings`, también con default en código) es la
  fuente de verdad. Estructura: `{ [moduleId]: { enabled: boolean, bot?: 'none'|'read'|'read_write' } }`.
- `botPermission(conf, moduleId)` devuelve `'none'` si el módulo está desactivado, sin importar
  el valor de `bot`. Un módulo desactivado = el bot pierde todo acceso automáticamente.
- El frontend tiene un **espejo** de esta lógica en `frontend/src/modules.js`
  (`MODULES`, `DEFAULT_MODULES_CONFIG`, `parseModulesConfig`, `moduleForPath`) — si cambiás la
  lista de módulos o los valores por defecto, **actualizá los dos lados** (backend
  `settings.ts` y frontend `modules.js`) o quedarán desincronizados.
- `kanban` y `contacts` tienen `bot: 'read_write'` fijo por diseño (crear/actualizar
  oportunidades es el núcleo del flujo). En el frontend, `kanban` se marca con
  `botFixed: 'read_write'` y **no** tiene `botOptions` — se muestra con un candado 🔒 en
  Ajustes, no editable. `contacts` sí es editable por el usuario (tiene `botOptions`).
- `dashboard` (Monitor) no tiene opciones de bot — es pura observabilidad, el bot no lo usa.

**Patrón para agregar un módulo nuevo que el bot pueda usar:**
1. Agregarlo a `DEFAULT_MODULES_CONFIG` en `settings.ts` (backend) y `modules.js` (frontend).
2. Si el bot necesita **leer** algo de él: agregar el contexto a la función que arma el
   system prompt en `conversation.ts` (siguiendo el patrón de `buildCatalogContext`), gateado
   por `botPermission(conf, 'tuModulo') !== 'none'`.
3. Si el bot necesita **escribir**: crear una `ToolDefinition` (ver `contacts.ts` como
   ejemplo simple) y agregarla condicionalmente a `tools[]` en `conversation.ts` cuando el
   permiso sea `'read_write'`.
4. Agregar el módulo a `MODULES` en `frontend/src/modules.js` con su `botOptions` (o `null` si
   el bot no lo usa, o `botFixed` si el permiso no debe ser editable).
5. Agregar el nodo correspondiente al array de módulos del Monitor en
   `frontend/src/pages/Dashboard.jsx` y al tipo `ModuleName` en `backend/src/events.ts` si
   querés que el módulo aparezca en el log de actividad en tiempo real.

---

## 7. Pausa manual/automática (human-in-the-loop) — `services/pause.ts`

- **Pausa manual:** toggle en el CRM → `setManualPause(contactId, true/false)`.
  `paused_reason='manual'`. Reactivar manualmente también resetea `injection_attempts` a 0
  (perdón completo de los strikes de seguridad).
- **Pausa automática al escribir el admin:** `onHumanMessage(contactId)` se llama desde el
  endpoint de envío manual de mensajes (`POST /api/opportunities/:id/messages`). Pone
  `is_paused=true, paused_reason='humano_escribiendo'`, actualiza `last_human_message_at`, y
  agenda un **job delayed de BullMQ** (`bot-resume` queue) a 2 minutos.
- **Por qué BullMQ y no `setTimeout`:** un timer en memoria se pierde si el contenedor
  reinicia. El job persiste en Redis. Cada mensaje humano nuevo agenda **otro** job (no
  cancela el anterior); el worker, al ejecutarse, compara `last_human_message_at` contra el
  momento actual — si pasaron menos de `RESUME_DELAY_MS` (2 min) es porque hubo un mensaje más
  reciente y ese job es un no-op (hay un job más nuevo en camino que sí va a reanudar en el
  momento correcto).
- **Si `paused_reason==='manual'`** cuando llega un mensaje humano nuevo, NO se sobreescribe a
  `'humano_escribiendo'` — se respeta la pausa manual indefinida.
- **Bloqueo de seguridad** (`paused_reason='seguridad'`) es completamente independiente de este
  mecanismo: no tiene timer, solo se levanta manualmente.

---

## 8. Guardia anti prompt-injection — `services/guard.ts`

- `classifyMessage(text)` llama a un modelo Groq **pequeño y rápido** (configurable,
  `groq_guard_model`, default `llama-3.1-8b-instant`) con `temperature: 0` y
  `response_format: json_object`, pidiendo `{"veredicto": "ok"|"sospechoso", "motivo": "..."}`.
- Diseñado **fail-open**: si la API falla o no hay API key, no penaliza al cliente.
- Calibrado para no castigar conversación normal (saludos, preguntas de negocio, quejas,
  mensajes mal escritos) — ver el prompt completo en `guard.ts` si necesitás ajustar la
  sensibilidad.
- `registerSuspiciousAttempt()` en `pause.ts` lleva la cuenta en `bot_status.injection_attempts`
  y aplica el bloqueo al llegar a `MAX_INJECTION_ATTEMPTS` (2, constante en `pause.ts`).

---

## 9. Seguridad de login — `security/ipGuard.ts` + `security/panel.ts`

Esto es un subsistema **separado** de la seguridad conversacional del bot; protege el
`POST /api/auth/login`.

- **IP real del cliente:** detrás de Cloudflare + Nginx, se lee de la cabecera
  `CF-Connecting-IP` (forwardeada explícitamente en `frontend/nginx.conf`). Fallback a
  `X-Forwarded-For` y luego `req.socket.remoteAddress`.
- **Escalamiento configurable por `.env`:** `LOGIN_COOLDOWN_THRESHOLD` (3) intentos → cooldown
  `LOGIN_COOLDOWN_MINUTES` (30); superar `LOGIN_BAN_THRESHOLD` (5) → baneo
  `LOGIN_BAN_HOURS` (24). Un login exitoso limpia el historial de esa IP.
- **Todo evento de login se registra** (`logSecurityEvent`), no solo los fallos: `VIEW`
  (alguien abrió la pantalla, vía `POST /api/auth/visit` que llama el frontend al montar
  `Login.jsx`), `OK`, `FAIL`, `COOLDOWN`, `BAN`. Cada línea del log tiene el nivel al principio
  para que los CLIs/consola lo coloreen.
- **Persistencia:** en memoria (`Map`) para velocidad + en disco en
  `backend/security/blocked-ips.json` (estado) y `security-events.log` (bitácora append-only,
  rota a `.old` si supera 10 MB). La carpeta se monta como **volumen Docker** al host
  (`./backend/security:/app/security`) para que sobreviva reinicios y sea revisable localmente.
- **Geolocalización:** país desde la cabecera `CF-IPCountry` (gratis, de Cloudflare); ciudad/
  región/ISP best-effort vía `ip-api.com`, cacheada por IP, con timeout de 2.5s, nunca bloquea
  la respuesta del login.
- **Consola de seguridad** (`security/panel.ts`): app Express **independiente**, mismo proceso
  Node que el backend principal (comparte el estado en memoria de `ipGuard.ts` sin necesidad
  de otra capa), en el puerto `SECURITY_PANEL_PORT` (default 5000). Sirve un único HTML con
  JS inline (sin build step, sin dependencias del frontend React) que hace polling cada 2s a
  `GET /api/blocked` y `GET /api/events`, y permite `POST /api/unblock` / `POST /api/ban`
  (bloqueo permanente manual, campo `permanent: true` en el registro).
- **Aislamiento de red:** en `docker-compose.yml`, tanto el puerto `3000` (backend) como el
  `5000` (panel de seguridad) están mapeados a `127.0.0.1:PUERTO:PUERTO` — **nunca** se les
  crea una ruta pública en Cloudflare Tunnel. Si alguna vez extendés el proyecto, **no
  publiques estos dos puertos**.

---

## 10. Variables de entorno (`.env` — no versionado; plantilla en `.env.example`)

| Variable | Propósito |
|---|---|
| `WHATSAPP_PHONE_NUMBER_ID`, `WHATSAPP_BUSINESS_ACCOUNT_ID`, `WHATSAPP_APP_ID`, `WHATSAPP_APP_SECRET`, `WHATSAPP_ACCESS_TOKEN`, `WHATSAPP_WEBHOOK_VERIFY_TOKEN` | Credenciales de Meta Cloud API. Editables desde Ajustes (se sincronizan acá). |
| `TELEGRAM_BOT_TOKEN` | Token del bot de Telegram (de @BotFather). Editable desde Ajustes → *Canales de mensajería*. Si falta o el canal Telegram está apagado, el worker de long-polling no sondea. |
| `CLOUDFLARE_TUNNEL_TOKEN` | Token del túnel (`cloudflared`), no editable desde el CRM. |
| `PUBLIC_WEBHOOK_URL` | Referencia informativa de la URL pública (`https://whatsapp.sanvardevs.men`). |
| `GROQ_API_KEY`, `GROQ_CHAT_MODEL`, `GROQ_WHISPER_MODEL`, `GROQ_GUARD_MODEL` | Editables desde Ajustes. |
| `POSTGRES_USER`, `POSTGRES_PASSWORD`, `POSTGRES_DB`, `POSTGRES_PORT` | Usados por el servicio `postgres` y para construir `DATABASE_URL`. |
| `REDIS_PASSWORD` | Auth de Redis (BullMQ). |
| `JWT_SECRET` | Firma de tokens de sesión del CRM. Si falta, se genera uno aleatorio por proceso (log de warning) — las sesiones no sobreviven un reinicio en ese caso. |
| `JWT_EXPIRES_IN` | Caducidad de sesión del panel (default `12h`). |
| `LOGIN_COOLDOWN_THRESHOLD`, `LOGIN_COOLDOWN_MINUTES`, `LOGIN_BAN_THRESHOLD`, `LOGIN_BAN_HOURS`, `LOGIN_WINDOW_MINUTES` | Parámetros del rate-limit de login. |
| `SECURITY_DIR` | Carpeta donde `ipGuard.ts` escribe sus archivos (`/app/security` dentro del contenedor). |
| `SECURITY_PANEL_PORT` | Puerto de la consola de seguridad (default 5000). |
| `ADMIN_EMAIL`, `ADMIN_PASSWORD` | Usuario admin sembrado en el primer arranque (`seedAdmin()` en `db.ts`; solo corre si `users` está vacía). |
| `BACKEND_PORT` | Puerto interno del backend (default 3000). |
| `NODE_ENV` | `development` en local. |

**No editables desde Ajustes** (requieren editar `.env` a mano y reiniciar): `CLOUDFLARE_TUNNEL_TOKEN`,
`POSTGRES_*`, `REDIS_PASSWORD`, `JWT_SECRET`, `JWT_EXPIRES_IN`, todas las `LOGIN_*`,
`SECURITY_*`, `ADMIN_*`, `BACKEND_PORT`.

---

## 11. Docker Compose — servicios

```yaml
postgres    # postgres:16-alpine, volumen pgdata, healthcheck pg_isready
redis       # redis:7-alpine, --requirepass, volumen redisdata, appendonly yes
backend     # build ./backend, monta .env y backend/security como volumenes,
            # puertos 127.0.0.1:3000 y 127.0.0.1:5000 (AMBOS solo localhost)
frontend    # build ./frontend, puerto 8080:80 (unico puerto pensado para exponerse,
            # aunque hoy tampoco pasa por el tunel salvo que se agregue esa ruta)
cloudflared # cloudflare/cloudflared:latest, token del tunel, unico puente a internet
```

Red interna `botcrm` (bridge) — todos los contenedores se resuelven por nombre de servicio
(`backend`, `postgres`, `redis`, `frontend`). El túnel de Cloudflare apunta a
`http://backend:3000` para los hostnames `whatsapp.sanvardevs.men` (webhook) y
`api.sanvardevs.men` (API pública `/v1`, canal web). **Telegram no pasa por el túnel**: su
worker hace conexiones **salientes** a la API de Telegram, así que no necesita ninguna ruta
entrante.

**Comandos de referencia:**
```bash
docker compose up -d --build      # reconstruir y levantar todo
docker compose logs backend -f    # logs en vivo
docker compose exec postgres psql -U botcrm -d botcrm   # acceso directo a la DB
```

---

## 12. Convenciones de testing usadas en este proyecto

No hay suite de tests automatizada todavía. La verificación se hizo manualmente en cada
feature, con este patrón (útil para replicarlo):

- **Backend:** `npx tsc --noEmit` dentro de `backend/` antes de cada rebuild, para atrapar
  errores de tipos sin necesidad de levantar Docker.
- **Webhooks simulados:** se probó el flujo de mensajes entrantes con `curl` armando el body
  JSON de Meta a mano y firmándolo con HMAC-SHA256 usando el `WHATSAPP_APP_SECRET`, ej.:
  ```bash
  SIG=$(python -c "import hmac,hashlib,sys; print('sha256='+hmac.new(b'APP_SECRET', sys.argv[1].encode(), hashlib.sha256).hexdigest())" "$BODY")
  curl -X POST http://localhost:3000/webhook/whatsapp -H "X-Hub-Signature-256: $SIG" -d "$BODY"
  ```
- **Contactos sintéticos:** para probar flujos como "oportunidad ganada → nuevo mensaje crea
  otra oportunidad" se usó un `wa_id` de prueba (ej. `15550009999`) y se borró al final con
  `DELETE FROM contacts WHERE wa_id=...` (cascada a `opportunities`/`messages`).
  **No dejar datos sintéticos en la base real** — siempre limpiar al terminar de probar.
  De igual manera, luego de crear registros vía Settings/Stock/etc. para pruebas de endpoints,
  se limpiaron con `DELETE FROM stock_items`, etc.
- **Smoke tests de endpoints:** login vía `curl` para obtener el JWT, luego requests
  autenticados con `Authorization: Bearer $TOKEN` contra `/api/*`, validando tanto el camino
  feliz como casos de error (IDs inválidos, JSON malformado, fechas inválidas → deben dar
  `400`, no un 500 con stack trace).
- **Seguridad de login:** se probó el escalamiento con cabeceras `CF-Connecting-IP` /
  `CF-IPCountry` falsas vía `curl` para simular distintas IPs sin afectar el acceso real.

---

## 13. Invariantes que NO hay que romper

1. **`contacts.wa_id` es inmutable.** El endpoint `PATCH /api/contacts/:id` rechaza
   explícitamente cualquier body que incluya `wa_id` (`400`). Es el identificador del contacto
   por canal (teléfono en WhatsApp; `web:<id>` / `tg:<chatId>` en web/Telegram) con el que se
   enrutan los mensajes.
2. **`contacts.notes` nunca se expone al bot.** Es el único campo de contacto que
   `buildContactDataLines()` (en `contacts.ts`) omite a propósito.
3. **El `contact_id` de las tools del bot siempre viene del servidor**, nunca de los argumentos
   que genera el modelo (ver §5). No cambiar este patrón al agregar tools nuevas.
4. **Los puertos 3000 (backend) y 5000 (consola de seguridad) no deben exponerse
   públicamente** — ni en Cloudflare Tunnel ni cambiando el binding en `docker-compose.yml`
   de `127.0.0.1:PUERTO:PUERTO` a `PUERTO:PUERTO`.
5. **La firma HMAC del webhook (`verifySignature` en `whatsapp.ts`) debe seguir validándose**
   antes de procesar cualquier POST a `/webhook/whatsapp`. Usa `crypto.timingSafeEqual` a
   propósito (resistente a timing attacks) — no reemplazar por `===`.
6. **`.env` nunca debe llegar a git** (está en `.gitignore` junto con
   `backend/security/*.json` y `*.log`). Si alguna vez un secreto se expone (pegado en un
   chat, commit accidental, etc.), hay que rotarlo desde el proveedor correspondiente
   (Meta, Groq, Cloudflare) y actualizarlo en Ajustes o el `.env`.
7. **El manejador de errores global en `index.ts`** nunca debe filtrar stack traces al
   cliente (`res.status(500).json({ error: 'Error interno del servidor' })`). Los `try/catch`
   con `console.error` + respuesta genérica son el patrón esperado en rutas nuevas.
8. **Deduplicación de mensajes por `wa_message_id`** debe mantenerse — Meta reintenta
   webhooks agresivamente si no responde `200` rápido.
9. **El timer de reanudación de 2 min debe seguir viviendo en BullMQ/Redis**, no en memoria
   del proceso (sobrevive reinicios del contenedor backend).
10. **Los campos de precio en `stock_items`/`combos` son `NUMERIC(12,2)`**, no `FLOAT` —
    evita errores de redondeo en dinero.
11. **Un canal apagado (`channels_config`) no debe recibir ni enviar.** Los tres puntos de
    entrada (webhook de WhatsApp, worker de Telegram, API web `/v1/chat/messages`) y las salidas
    (`deliverReply` del bot y el envío manual del asesor) consultan `isChannelEnabled()`. Al
    agregar un canal nuevo, respetá este gateo en **ambos** sentidos (entrada y salida).

---

## 14. Cómo extender el sistema de forma segura (checklist genérico)

Al agregar cualquier feature nueva de tipo "módulo de datos" (como se hizo con Calendario,
Proyectos, Stock):

1. **Tabla(s)** en `db.ts`: agregar al `SCHEMA` + su(s) `ALTER TABLE IF NOT EXISTS` en
   `migrate()` (para bases ya existentes).
2. **Servicio** en `services/`: funciones de acceso a datos + (si el bot lo toca) función de
   contexto (`buildXContext`) y/o `ToolDefinition`s.
3. **Rutas** en `routes/api.ts`: CRUD protegido por `requireAuth` (ya aplicado globalmente vía
   `apiRouter.use(requireAuth)` después de `/auth/login` y `/auth/visit`). Validar tipos de
   entrada explícitamente (ver `idParam()`, `isValidDate()` como helpers ya existentes)
   — nunca confiar en que el body tenga la forma esperada.
4. **Integración en `conversation.ts`** si el bot participa: leer `botPermission()`, agregar
   contexto/tools condicionalmente, actualizar el texto del system prompt dinámico
   (`schedulingContext`/`toolLines`) para que el modelo sepa qué puede y no puede hacer.
5. **`events.ts`**: agregar el nuevo módulo al union type `ModuleName` si querés que aparezca
   en el log de actividad del Monitor.
6. **Frontend:**
   - `api.js`: métodos fetch para el nuevo CRUD.
   - `modules.js`: entrada en `MODULES` y `DEFAULT_MODULES_CONFIG` (mismo `id` que el backend).
   - Página nueva en `pages/`, ruta en `App.jsx`, entrada en el sidebar (`Layout.jsx` la arma
     automático desde `MODULES`, no hace falta tocarlo si ya está en `modules.js`).
   - `Dashboard.jsx`: agregar el nodo al array de módulos del Monitor si corresponde.
   - `Settings.jsx`: no requiere cambios si el módulo sigue el patrón estándar de
     `ModulesSection` (ya itera sobre `MODULES` genéricamente).
7. **Compilar y verificar antes de dar por terminado:**
   ```bash
   cd backend && npx tsc --noEmit
   cd frontend && npm run build
   docker compose up -d --build backend frontend
   ```
   y probar con `curl` autenticado + revisar logs (`docker compose logs backend --tail 50`).

---

## 15. Estado del negocio / contexto de producto (no técnico, pero relevante)

- Empresa: **Sanvar Devs**, servicios tecnológicos (desarrollo web/móvil, automatizaciones IA,
  consultoría). Número de WhatsApp Business real: `+1 (809) 751-1932`.
- Dominio: `sanvardevs.men`, gestionado en Cloudflare. Subdominio del webhook:
  `whatsapp.sanvardevs.men`; API pública `/v1`: `api.sanvardevs.men`.
- **Telegram** (`@SANVARDEVS_BOT`) es el canal alternativo **gratuito**: la API de WhatsApp
  cobra por mensaje, así que el plan es operar principalmente por Telegram y apagar WhatsApp
  desde Ajustes cuando convenga (el on/off por canal existe justamente para eso). El canal web
  (widget/API `/v1`) también sigue disponible.
- Es un proyecto de **un solo usuario admin** (no hay roles ni multiusuario) — decisión
  explícita para mantenerlo simple.
- El catálogo de servicios **ya no está hardcodeado en el prompt**: se reemplazó por el
  módulo Stock (servicios/productos/combos reales, con precios y disponibilidad). El
  `DEFAULT_SYSTEM_PROMPT` en `settings.ts` todavía tiene una lista de servicios de ejemplo
  como fallback/contexto de personalidad — al ajustarlo, considerar si conviene reducirlo
  ahora que Stock cubre el catálogo real.

# API Pública de BotCRM — Referencia

Base URL: **`https://api.sanvardevs.men/v1`**
(en local: `http://localhost:3000/v1`)

Sirve para integrar el bot y el catálogo a cualquier app externa (páginas web,
apps móviles, otros backends), **con o sin el widget de chat**. Todo lo que
entra por esta API cae en el mismo CRM: contactos, oportunidades en el Kanban,
chat en vivo, pausado humano, guardia anti-injection, etc.

---

## Autenticación

Todos los endpoints (salvo `GET /v1` y `GET /v1/widget.js`) requieren un token:

```
Authorization: Bearer botcrm_xxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxx
```

- Los tokens se crean/eliminan en **CRM → Ajustes → Tokens de la API pública**.
- Cada token tiene **permisos por módulo** (`chat`, `stock`) con niveles
  `ninguno / lectura / lectura y escritura`.
- El token se muestra **una sola vez** al crearlo (solo se guarda su hash).
- Eliminar un token lo invalida de inmediato.
- **Rate limit:** `PUBLIC_API_RPM` solicitudes/minuto por token (default 60).
  Al excederlo: `429` con cabecera `Retry-After`.

### Errores comunes

| Código | Significado |
|---|---|
| `400` | Parámetros inválidos (el body indica cuál) |
| `401` | Token faltante, inválido o eliminado |
| `403` | El token no tiene el permiso requerido para ese endpoint |
| `429` | Rate limit del token excedido |

---

## `GET /v1` — índice (sin auth)

Devuelve un JSON autodocumentado con la lista de endpoints. Útil para
descubrir la API desde cualquier cliente.

---

## `POST /v1/chat/messages` — hablar con el bot

**Permiso:** `chat: lectura y escritura`

El corazón de la integración: envía un mensaje como un "visitante" y devuelve
la respuesta del bot **en la misma llamada**. Crea (o continúa) el contacto y
la oportunidad en el CRM automáticamente.

```bash
curl -X POST https://api.sanvardevs.men/v1/chat/messages \
  -H "Authorization: Bearer botcrm_TU_TOKEN" \
  -H "Content-Type: application/json" \
  -d '{
    "visitor_id": "usuario-123",
    "message": "Hola, quiero una página web",
    "name": "Juan Pérez"
  }'
```

| Campo | Tipo | Notas |
|---|---|---|
| `visitor_id` | string, requerido | 8–64 caracteres `[A-Za-z0-9_-]`. Es la **identidad estable** del usuario final en tu app: usá siempre el mismo valor para la misma persona y la conversación continúa (y el CRM no crea contactos duplicados). |
| `message` | string, requerido | 1–4000 caracteres. |
| `name` | string, opcional | Nombre visible del contacto en el CRM. |

**Respuesta:**

```json
{
  "reply": "¡Hola! Claro, contame qué tipo de página necesitás…",
  "bot_active": true,
  "status": "ok",
  "opportunity_id": 42
}
```

| Campo | Significado |
|---|---|
| `reply` | Texto del bot, o `null` si no respondió (ver `status`). |
| `bot_active` | `false` = el bot está pausado para este contacto (un asesor humano tomó la conversación). Seguí haciendo polling (abajo) para recibir sus mensajes. |
| `status` | `ok` (respondió) · `paused` (bot pausado, sin respuesta automática) · `blocked` (contacto bloqueado por seguridad) · `empty` (mensaje sin contenido interpretable) · `error` (fallo interno del LLM). |
| `opportunity_id` | Oportunidad del Kanban a la que quedó ligado el mensaje. |

> **Nota:** la llamada es síncrona e incluye la generación del LLM — típicamente
> 1‑4 s. Ajustá tus timeouts a ≥ 30 s.

---

## `GET /v1/chat/messages` — leer la conversación (polling)

**Permiso:** `chat: lectura`

Devuelve los mensajes de la conversación activa de un visitante posteriores a
`after_id`. Es la vía para recibir las **respuestas manuales del asesor
humano** (cuando el bot está pausado) y para reconstruir el historial.

```bash
curl "https://api.sanvardevs.men/v1/chat/messages?visitor_id=usuario-123&after_id=0" \
  -H "Authorization: Bearer botcrm_TU_TOKEN"
```

**Respuesta:**

```json
{
  "bot_active": true,
  "opportunity_id": 42,
  "messages": [
    { "id": 101, "from": "visitor", "text": "Hola", "at": "2026-07-12T15:04:05.000Z" },
    { "id": 102, "from": "bot", "text": "¡Hola! ¿En qué te ayudo?", "at": "…" },
    { "id": 107, "from": "humano", "text": "Soy Javier, te preparo la cotización", "at": "…" }
  ]
}
```

- `from` es `visitor` (el usuario final), `bot` o `humano` (asesor desde el CRM).
- Guardá el `id` más alto recibido y usalo como `after_id` del próximo poll
  (cada 3–5 s es razonable). Máximo 50 mensajes por respuesta.
- Solo devuelve mensajes de **ese** `visitor_id`: no hay forma de leer
  conversaciones ajenas.

---

## `GET /v1/stock` — catálogo (solo lectura)

**Permiso:** `stock: lectura`

Catálogo vigente en JSON estructurado: servicios y productos **activos** y
combos **no vencidos**. Ideal para mostrar precios/disponibilidad en una web
sin pasar por el bot.

```bash
curl https://api.sanvardevs.men/v1/stock \
  -H "Authorization: Bearer botcrm_TU_TOKEN"
```

**Respuesta (forma):**

```json
{
  "services": [{ "id": 1, "name": "Página web básica", "price": "300.00", "description": "…", "discount": "" }],
  "products": [{ "id": 2, "name": "Router WiFi", "price": "45.00", "stock_qty": 8, "available": true, "discount": "10% off" }],
  "combos":   [{ "id": 1, "name": "Web + Router", "price": "320.00", "limited_time": true, "expires_at": "…", "items": [{ "name": "Página web básica", "quantity": 1 }] }]
}
```

---

## Widget de chat embebible (opcional)

Si en vez de consumir la API directo querés el chat listo para pegar:

### Modo burbuja flotante (default)

```html
<script src="https://api.sanvardevs.men/v1/widget.js"
        data-token="botcrm_TU_TOKEN" async></script>
```

### Modo inline (incrustado donde vos quieras)

```html
<!-- Opción A: dentro de un contenedor tuyo -->
<div id="mi-chat" style="max-width:420px"></div>
<script src="https://api.sanvardevs.men/v1/widget.js"
        data-token="botcrm_TU_TOKEN"
        data-mode="inline"
        data-container="#mi-chat" async></script>

<!-- Opción B: sin contenedor, se inserta justo donde está el <script> -->
<script src="https://api.sanvardevs.men/v1/widget.js"
        data-token="botcrm_TU_TOKEN"
        data-mode="inline" async></script>
```

### Atributos

| Atributo | Default | Descripción |
|---|---|---|
| `data-token` | — | Requerido. Token con permiso de chat. |
| `data-mode` | `floating` | `floating` (burbuja) o `inline` (incrustado). |
| `data-container` | — | Selector CSS del contenedor (solo inline). Si falta, se inserta junto al `<script>`. |
| `data-title` | "Chatea con nosotros" | Título del encabezado. |
| `data-color` | `#128C7E` | Color principal (hex). |
| `data-height` | `500px` | Alto del chat (solo inline). |
| `data-api` | origen del script | Override del origen de la API (útil para pruebas locales). |

- Funciona en **cualquier página, incluido `localhost`** — no hay validación
  de dominio (el token es válido desde cualquier origen).
- El widget guarda la identidad del visitante en `localStorage`
  (`botcrm_visitor_id`), así la conversación continúa entre visitas.

---

## Seguridad — qué puede y qué no puede hacer un token

- Un token **solo** accede a los endpoints `/v1` según sus permisos. Jamás
  abre rutas administrativas del CRM (son sistemas de autenticación distintos).
- El chat solo expone la conversación del `visitor_id` consultado; los datos
  internos del CRM (otros clientes, proyectos, citas) **no** son accesibles.
- Si un token va a vivir en el JavaScript de una página pública, cualquiera
  puede copiarlo: dale **solo permiso de chat** y contá con el rate limit.
  Para apps server-side podés darle también `stock: lectura`.
- ¿Token comprometido? Eliminálo en Ajustes (deja de funcionar al instante) y
  creá otro.

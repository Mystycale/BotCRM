# -*- coding: utf-8 -*-
"""Genera docs/Guia-Operativa-BotCRM.pdf: manual paso a paso para el dueno del proyecto."""

from reportlab.lib.pagesizes import letter
from reportlab.lib import colors
from reportlab.lib.units import cm
from reportlab.lib.styles import getSampleStyleSheet, ParagraphStyle
from reportlab.platypus import (
    SimpleDocTemplate, Paragraph, Spacer, Table, TableStyle,
    ListFlowable, ListItem, PageBreak, HRFlowable, KeepTogether
)
from reportlab.lib.enums import TA_CENTER

OUT = "Guia-Operativa-BotCRM.pdf"

# ---------------------------------------------------------------- estilos --
styles = getSampleStyleSheet()

NAVY = colors.HexColor("#0f172a")
GREEN = colors.HexColor("#128C7E")
GREEN_DARK = colors.HexColor("#075E54")
GRAY = colors.HexColor("#475569")
LIGHT_BG = colors.HexColor("#f1f5f9")
CODE_BG = colors.HexColor("#0b1220")
WARN_BG = colors.HexColor("#fef3c7")
WARN_BORDER = colors.HexColor("#f59e0b")

styles.add(ParagraphStyle("CoverTitle", parent=styles["Title"], fontSize=30, textColor=GREEN_DARK, spaceAfter=6))
styles.add(ParagraphStyle("CoverSub", parent=styles["Normal"], fontSize=14, textColor=GRAY, alignment=TA_CENTER, spaceAfter=4))
styles.add(ParagraphStyle("H1", parent=styles["Heading1"], fontSize=18, textColor=GREEN_DARK,
                           spaceBefore=18, spaceAfter=8, borderPadding=0))
styles.add(ParagraphStyle("H2", parent=styles["Heading2"], fontSize=13, textColor=NAVY, spaceBefore=12, spaceAfter=6))
styles.add(ParagraphStyle("Body", parent=styles["Normal"], fontSize=10.3, leading=15, textColor=colors.HexColor("#1e293b"), spaceAfter=6))
styles.add(ParagraphStyle("Small", parent=styles["Normal"], fontSize=8.7, leading=12, textColor=GRAY))
styles.add(ParagraphStyle("Step", parent=styles["Normal"], fontSize=10.3, leading=15, spaceAfter=4, leftIndent=0))
styles.add(ParagraphStyle("CodeBlock", parent=styles["Normal"], fontName="Courier", fontSize=9, leading=13,
                           textColor=colors.HexColor("#e2e8f0"), backColor=CODE_BG,
                           borderPadding=8, spaceAfter=8, spaceBefore=2))
styles.add(ParagraphStyle("WarnTitle", parent=styles["Normal"], fontSize=10, leading=14, textColor=colors.HexColor("#92400e"), fontName="Helvetica-Bold"))
styles.add(ParagraphStyle("Warn", parent=styles["Normal"], fontSize=9.7, leading=14, textColor=colors.HexColor("#78350f")))

story = []

def h1(text):
    story.append(Paragraph(text, styles["H1"]))
    story.append(HRFlowable(width="100%", thickness=1, color=colors.HexColor("#cbd5e1"), spaceAfter=8))

def h2(text):
    story.append(Paragraph(text, styles["H2"]))

def p(text):
    story.append(Paragraph(text, styles["Body"]))

def step(n, text):
    story.append(Paragraph(f"<b>{n}.</b> {text}", styles["Step"]))

def code(text):
    story.append(Paragraph(text.replace("\n", "<br/>").replace(" ", "&nbsp;"), styles["CodeBlock"]))

def link(url, label=None):
    label = label or url
    return f'<a href="{url}" color="#1d4ed8"><u>{label}</u></a>'

def warn(title, text):
    tbl = Table([[Paragraph(f"⚠ {title}", styles["WarnTitle"])], [Paragraph(text, styles["Warn"])]], colWidths=[16*cm])
    tbl.setStyle(TableStyle([
        ("BACKGROUND", (0, 0), (-1, -1), WARN_BG),
        ("BOX", (0, 0), (-1, -1), 1, WARN_BORDER),
        ("LEFTPADDING", (0, 0), (-1, -1), 10),
        ("RIGHTPADDING", (0, 0), (-1, -1), 10),
        ("TOPPADDING", (0, 0), (-1, -1), 6),
        ("BOTTOMPADDING", (0, 0), (-1, -1), 8),
    ]))
    story.append(Spacer(1, 4))
    story.append(tbl)
    story.append(Spacer(1, 8))

def bullets(items):
    story.append(ListFlowable(
        [ListItem(Paragraph(t, styles["Body"]), leftIndent=10) for t in items],
        bulletType="bullet", start="•", leftIndent=14,
    ))

def kv_table(rows, col_widths=(5.5*cm, 10.5*cm)):
    data = [[Paragraph(f"<b>{k}</b>", styles["Small"]), Paragraph(v, styles["Small"])] for k, v in rows]
    tbl = Table(data, colWidths=list(col_widths))
    tbl.setStyle(TableStyle([
        ("BACKGROUND", (0, 0), (-1, -1), LIGHT_BG),
        ("GRID", (0, 0), (-1, -1), 0.5, colors.white),
        ("VALIGN", (0, 0), (-1, -1), "TOP"),
        ("LEFTPADDING", (0, 0), (-1, -1), 8),
        ("RIGHTPADDING", (0, 0), (-1, -1), 8),
        ("TOPPADDING", (0, 0), (-1, -1), 6),
        ("BOTTOMPADDING", (0, 0), (-1, -1), 6),
    ]))
    story.append(tbl)
    story.append(Spacer(1, 10))

# ============================================================= PORTADA ====
story.append(Spacer(1, 5*cm))
story.append(Paragraph("BotCRM", styles["CoverTitle"]))
story.append(Paragraph("Guía Operativa Paso a Paso", styles["CoverSub"]))
story.append(Paragraph("CRM con agente IA para WhatsApp — Sanvar Devs", styles["CoverSub"]))
story.append(Spacer(1, 1*cm))
story.append(Paragraph("Manual de uso personal: cómo arrancar el sistema, cambiar credenciales,<br/>"
                        "gestionar Cloudflare y Meta, y mantener todo funcionando.", styles["CoverSub"]))
story.append(Spacer(1, 0.6*cm))
story.append(Paragraph("Documento de uso privado. No compartir: contiene rutas a paneles con credenciales.", styles["Small"]))
story.append(PageBreak())

# ============================================================ INDICE ======
h1("Índice")
toc_items = [
    "1. Resumen del sistema y URLs importantes",
    "2. Requisitos previos",
    "3. Arrancar y detener el proyecto",
    "4. Acceder al CRM y cambiar la contraseña",
    "5. Cambiar credenciales (dos formas)",
    "6. Gestión de Cloudflare (túnel y dominio)",
    "7. Gestión de Meta / WhatsApp Business",
    "8. Consola de seguridad (puerto 5000)",
    "9. Comandos útiles de Docker",
    "10. Copias de seguridad de la base de datos",
    "11. Migrar a un servidor (VPS) para producción",
    "12. Checklist de mantenimiento y rotación de tokens",
    "13. Solución de problemas comunes",
]
bullets(toc_items)
story.append(PageBreak())

# ==================================================== 1. RESUMEN ==========
h1("1. Resumen del sistema y URLs importantes")
p("BotCRM es tu CRM propio que atiende WhatsApp con un agente de IA (Groq/Llama), guarda clientes y "
  "oportunidades en un Kanban, agenda llamadas, gestiona un catálogo de stock, y te permite tomar el "
  "control manual de cualquier conversación en cualquier momento. Todo corre en Docker en tu propia PC "
  "(y más adelante en un servidor), con una base de datos PostgreSQL persistente.")

kv_table([
    ("CRM (panel principal)", "http://localhost:8080 — acá gestionás Kanban, Clientes, Calendario, Proyectos, Stock y Ajustes."),
    ("Backend / API", "http://localhost:3000 — no se usa directo, es el motor detrás del CRM."),
    ("Consola de seguridad", "http://localhost:5000 — ver intentos de login y bloquear/desbloquear IPs. Solo local."),
    ("Webhook público (Meta)", "https://whatsapp.sanvardevs.men — por acá llegan los mensajes de WhatsApp, vía Cloudflare Tunnel."),
    ("Carpeta de logs de seguridad", "backend/security/ dentro del proyecto — revisable con cualquier editor de texto."),
])

warn("Importante sobre este documento",
     "Este PDF es para vos, no lo compartas: aunque no tiene contraseñas en texto, sí explica cómo llegar "
     "a los paneles de administración. Las credenciales reales viven únicamente en el archivo .env de tu "
     "proyecto (nunca en este PDF).")

# ==================================================== 2. REQUISITOS =======
h1("2. Requisitos previos")
bullets([
    f"{link('https://www.docker.com/products/docker-desktop/', 'Docker Desktop')} instalado y corriendo en Windows (con WSL2 habilitado).",
    "Una terminal (PowerShell o Git Bash) con acceso a la carpeta del proyecto.",
    "Cuenta de Cloudflare con el dominio ya agregado (sanvardevs.men).",
    f"Cuenta de {link('https://developers.facebook.com/apps/', 'Meta for Developers')} con la app de WhatsApp Business ya creada.",
    f"API key de {link('https://console.groq.com/keys', 'Groq')} (el proveedor de IA que usa el bot).",
])

# ================================================ 3. ARRANCAR/DETENER =====
h1("3. Arrancar y detener el proyecto")
p("Todo el sistema se maneja con Docker Compose desde la carpeta raíz del proyecto.")

h2("Arrancar todo (primera vez o tras cambios de código)")
code("docker compose up -d --build")

h2("Arrancar sin reconstruir (ya estaba compilado, solo reinicia)")
code("docker compose up -d")

h2("Detener todo")
code("docker compose down")

h2("Detener y reiniciar un solo servicio (ej: backend)")
code("docker compose restart backend")

h2("Ver que los 5 contenedores estén corriendo")
code("docker compose ps")
p("Deberías ver <b>postgres</b>, <b>redis</b>, <b>backend</b>, <b>frontend</b> y <b>cloudflared</b>, todos en estado "
   "\"Up\" (postgres y redis además dicen \"healthy\").")

# ============================================ 4. ACCEDER Y CAMBIAR PASS ===
h1("4. Acceder al CRM y cambiar la contraseña")
step(1, f"Abrí {link('http://localhost:8080', 'http://localhost:8080')} en tu navegador.")
step(2, "Ingresá con el email y la contraseña que están guardados en el archivo <b>.env</b> del proyecto, "
        "en las variables <b>ADMIN_EMAIL</b> y <b>ADMIN_PASSWORD</b>.")
step(3, "Por ahora, para cambiar la contraseña del admin hay que editarla directo en la base de datos "
        "(no hay pantalla de \"cambiar contraseña\" todavía). Si querés esa función, pedímela en una próxima sesión.")

warn("Sesión con caducidad",
     "Por seguridad, la sesión del panel expira cada 12 horas (configurable con JWT_EXPIRES_IN en el .env). "
     "Pasado ese tiempo, el CRM te va a pedir loguearte de nuevo — es esperado, no es un error.")

# ======================================= 5. CAMBIAR CREDENCIALES ==========
h1("5. Cambiar credenciales")
p("Hay dos formas de actualizar credenciales (token de WhatsApp, API key de Groq, etc.). Preferí siempre "
  "la <b>Opción A</b> si el sistema ya está corriendo.")

h2("Opción A — Desde el CRM (recomendado)")
step(1, "Entrá al CRM → menú lateral → <b>Ajustes</b>.")
step(2, "En la sección \"Credenciales (Meta y Groq)\" vas a ver todos los campos sensibles ocultos como "
        "contraseña, con un botón \"Ver\" para revelarlos.")
step(3, "Editá el valor que necesites y hacé click en <b>\"Guardar cambios\"</b>.")
step(4, "El sistema guarda el valor en la base de datos <b>y</b> reescribe automáticamente el archivo "
        "<b>.env</b> del proyecto. No hace falta reiniciar nada.")

h2("Opción B — Editando el archivo .env directamente")
step(1, "Abrí el archivo <b>.env</b> (raíz del proyecto) con cualquier editor de texto.")
step(2, "Cambiá el valor de la variable correspondiente (por ejemplo <b>GROQ_API_KEY=...</b>).")
step(3, "Guardá el archivo y reiniciá el backend para que tome el cambio:")
code("docker compose restart backend")

warn("Nunca subas el .env a GitHub",
     "El archivo .env está en .gitignore a propósito. Contiene todos tus secretos reales. Si alguna vez "
     "hacés \"git add .\" a mano, revisá que no se cuele.")

story.append(PageBreak())

# ======================================= 6. CLOUDFLARE =====================
h1("6. Gestión de Cloudflare (túnel y dominio)")
p(f"El dominio <b>sanvardevs.men</b> está gestionado en {link('https://dash.cloudflare.com', 'dash.cloudflare.com')}. "
  f"El túnel que conecta tu PC/servidor con internet se administra desde "
  f"{link('https://one.dash.cloudflare.com', 'one.dash.cloudflare.com')} (Zero Trust → Networking → Tunnels).")

h2("Ver el estado del túnel")
step(1, f"Entrá a {link('https://one.dash.cloudflare.com', 'one.dash.cloudflare.com')} → Networking → Tunnels.")
step(2, "Buscá el túnel <b>botcrm-whatsapp</b>. Debe decir \"Healthy\" en verde mientras el contenedor "
        "<b>cloudflared</b> esté corriendo (docker compose up).")

h2("Agregar un nuevo subdominio (publicar otra parte de la app)")
step(1, "Click en el túnel <b>botcrm-whatsapp</b> → pestaña <b>Public Hostname</b> (o Routes).")
step(2, "Click en \"Add a public hostname\" → elegí subdominio + dominio sanvardevs.men.")
step(3, "Service Type: <b>HTTP</b>. URL: el nombre del contenedor interno + puerto, ej. "
        "<font face=\"Courier\">http://frontend:80</font> o <font face=\"Courier\">http://backend:3000</font>.")
step(4, "Guardá. Cloudflare crea el registro DNS automáticamente.")

warn("Nunca publiques el puerto 5000 (consola de seguridad)",
     "La consola de seguridad y el puerto 3000 del backend están atados a 127.0.0.1 a propósito. "
     "No les crees una ruta pública en Cloudflare, son solo para vos en la máquina local/servidor.")

h2("Rotar el token del túnel (si alguna vez se filtró)")
step(1, "En Tunnels → botcrm-whatsapp → panel derecho \"Refresh token\".")
step(2, "Copiá el nuevo token y actualizalo en el .env (variable <b>CLOUDFLARE_TUNNEL_TOKEN</b>) o desde Ajustes si se agrega ahí.")
step(3, "Reiniciá el contenedor del túnel:")
code("docker compose up -d --build cloudflared")

story.append(PageBreak())

# ======================================= 7. META / WHATSAPP ================
h1("7. Gestión de Meta / WhatsApp Business")
p(f"La app se administra en {link('https://developers.facebook.com/apps', 'developers.facebook.com/apps')} "
  f"y la cuenta de WhatsApp Business en {link('https://business.facebook.com/wa/manage/', 'business.facebook.com/wa/manage')}.")

h2("Obtener el App Secret")
step(1, "Entrá a tu app en Meta Developers → <b>App settings → Basic</b>.")
step(2, "Buscá \"App Secret\" → click \"Show\" (pide tu contraseña de Facebook).")
step(3, "Copialo y pegalo en Ajustes del CRM (campo \"App Secret\").")

h2("Generar un nuevo token de acceso permanente")
step(1, f"Andá a {link('https://business.facebook.com/settings', 'business.facebook.com/settings')} → "
        "Usuarios → Usuarios del sistema.")
step(2, "Seleccioná tu usuario del sistema → \"Generar nuevo token\".")
step(3, "Elegí la app, marcá los permisos <b>whatsapp_business_messaging</b> y <b>whatsapp_business_management</b>, "
        "y en expiración elegí <b>\"Nunca\"</b>.")
step(4, "Copiá el token y pegalo en Ajustes del CRM (campo \"Access Token\").")

warn("Si agregás un número de teléfono nuevo",
     "El Phone Number ID y el WhatsApp Business Account ID cambian. Actualizalos en Ajustes del CRM, y "
     "verificá en Business Settings → Usuarios del sistema → Agregar activos, que el token tenga acceso "
     "a la nueva cuenta de WhatsApp.")

h2("Configurar (o reconfigurar) el webhook")
step(1, "En tu app → producto <b>WhatsApp → Configuración</b>.")
step(2, "URL de devolución de llamada: <font face=\"Courier\">https://whatsapp.sanvardevs.men/webhook/whatsapp</font>")
step(3, "Token de verificación: el valor de <b>WHATSAPP_WEBHOOK_VERIFY_TOKEN</b> en tu .env.")
step(4, "Click \"Verificar y guardar\" (el backend debe estar corriendo para que esto funcione).")
step(5, "Suscribite al campo <b>messages</b>.")

story.append(PageBreak())

# ======================================= 8. CONSOLA SEGURIDAD ==============
h1("8. Consola de seguridad (puerto 5000)")
p(f"Abrí {link('http://localhost:5000', 'http://localhost:5000')} en el navegador de la máquina donde corre "
  "el proyecto. Es una app aparte del CRM, solo accesible localmente.")

bullets([
    "Panel izquierdo: IPs que activaron cooldown (30 min) o bloqueo (24 h), con país y ciudad aproximada.",
    "Botón <b>Desbloquear</b>: libera esa IP al instante.",
    "Botón <b>Bloqueo permanente</b>: banea esa IP para siempre (hasta que la desbloquees).",
    "Campo de texto arriba a la derecha: para bloquear cualquier IP a mano, aunque no haya intentado nada aún.",
    "Panel derecho: registro de eventos en vivo (vistas de login, éxitos, fallos, cooldowns, baneos), coloreado.",
])

h2("Reglas actuales de bloqueo (configurables en el .env)")
kv_table([
    ("3 intentos fallidos", "Cooldown de 30 minutos (LOGIN_COOLDOWN_THRESHOLD / LOGIN_COOLDOWN_MINUTES)"),
    ("Más de 5 intentos", "Bloqueo de 24 horas (LOGIN_BAN_THRESHOLD / LOGIN_BAN_HOURS)"),
], col_widths=(6*cm, 10*cm))

h2("Monitores alternativos por terminal")
p("Dentro de <font face=\"Courier\">backend/security/</font> hay dos scripts que muestran el mismo log "
  "coloreado en la terminal, sin necesitar el navegador:")
bullets([
    "Windows: click derecho en <b>monitor.ps1</b> → \"Ejecutar con PowerShell\".",
    "Linux/macOS: <font face=\"Courier\">chmod +x monitor.sh && ./monitor.sh</font>",
])

# ======================================= 9. COMANDOS DOCKER =================
h1("9. Comandos útiles de Docker")
kv_table([
    ("Ver logs del backend en vivo", "docker compose logs backend -f"),
    ("Ver logs de todos los servicios", "docker compose logs -f"),
    ("Reiniciar solo el backend", "docker compose restart backend"),
    ("Reconstruir tras cambios de código", "docker compose up -d --build"),
    ("Entrar a la base de datos", "docker compose exec postgres psql -U botcrm -d botcrm"),
    ("Ver contenedores corriendo", "docker compose ps"),
    ("Apagar todo (sin borrar datos)", "docker compose down"),
], col_widths=(6.5*cm, 9.5*cm))

# ======================================= 10. BACKUPS =========================
h1("10. Copias de seguridad de la base de datos")
p("Todos los datos (clientes, conversaciones, oportunidades, proyectos, stock, citas) viven en el volumen "
  "de PostgreSQL. Te recomiendo hacer un backup periódico, sobre todo antes de migrar a un servidor.")

h2("Crear un backup")
code("docker compose exec postgres pg_dump -U botcrm botcrm > backup.sql")

h2("Restaurar un backup")
code("cat backup.sql | docker compose exec -T postgres psql -U botcrm -d botcrm")

story.append(PageBreak())

# ======================================= 11. MIGRAR A VPS ====================
h1("11. Migrar a un servidor (VPS) para producción")
p("Mientras probás, todo corre en tu PC. Cuando quieras que el CRM esté disponible 24/7 sin depender de "
  f"que tu PC esté encendida, migrás a un VPS. Recomendado: {link('https://www.hetzner.com/cloud', 'Hetzner Cloud')} "
  "(el plan más chico alcanza).")

step(1, "Contratá el VPS (Ubuntu 22.04 o 24.04) e instalá Docker y Docker Compose ahí.")
step(2, "Copiá toda la carpeta del proyecto al servidor (incluido el .env) — por ejemplo con "
        "<font face=\"Courier\">scp</font> o clonando el repo y copiando el .env aparte (no está en git).")
step(3, "Hacé un backup de la base de datos local (sección 10) y restauralo en el servidor.")
step(4, "En el servidor: <font face=\"Courier\">docker compose up -d --build</font>")
step(5, "En tu PC: apagá el contenedor <font face=\"Courier\">cloudflared</font> local "
        "(<font face=\"Courier\">docker compose stop cloudflared</font>).")

warn("No hace falta tocar nada en Meta ni en Cloudflare",
     "El túnel usa el mismo token esté donde esté corriendo. La URL pública "
     "(whatsapp.sanvardevs.men) no cambia, así que el webhook configurado en Meta sigue funcionando "
     "sin que tengas que volver a verificarlo.")

# ======================================= 12. CHECKLIST ========================
h1("12. Checklist de mantenimiento y rotación de tokens")
bullets([
    "Cada cierto tiempo, rotá el <b>Groq API Key</b> desde console.groq.com/keys y actualizalo en Ajustes.",
    "Si alguna vez pegaste un token en un chat, una captura de pantalla, o un mensaje — rotalo apenas puedas.",
    "Revisá la consola de seguridad (puerto 5000) de vez en cuando para ver si hay IPs sospechosas repitiéndose.",
    "Hacé un backup de la base de datos (sección 10) antes de cualquier cambio grande.",
    "Verificá en Meta Business Settings que el token permanente siga vigente y con los permisos correctos.",
])

# ======================================= 13. TROUBLESHOOTING ==================
h1("13. Solución de problemas comunes")

h2("El CRM no carga (localhost:8080 no responde)")
bullets([
    "Verificá que Docker Desktop esté corriendo.",
    "Corré <font face=\"Courier\">docker compose ps</font> y confirmá que \"frontend\" y \"backend\" digan \"Up\".",
    "Si no, corré <font face=\"Courier\">docker compose up -d --build</font> de nuevo.",
])

h2("El bot no responde por WhatsApp")
bullets([
    "Confirmá que el webhook esté verificado en Meta (sección 7).",
    "Revisá el Monitor dentro del CRM (nodo \"Webhook Meta\") para ver si llegan los mensajes.",
    "Revisá <font face=\"Courier\">docker compose logs backend -f</font> mientras mandás un mensaje de prueba.",
    "Verificá que el token de acceso de WhatsApp no haya expirado (si usaste uno temporal por error).",
])

h2("No puedo entrar al CRM (login rechazado varias veces)")
bullets([
    "Puede que tu IP haya entrado en cooldown por intentos fallidos. Revisá la consola de seguridad "
    "(puerto 5000) y desbloqueala si sos vos.",
])

story.append(Spacer(1, 1*cm))
story.append(HRFlowable(width="100%", thickness=1, color=colors.HexColor("#cbd5e1")))
story.append(Spacer(1, 0.3*cm))
story.append(Paragraph("Documento generado para uso personal — proyecto BotCRM (Sanvar Devs).", styles["Small"]))

# ------------------------------------------------------------------ build --
doc = SimpleDocTemplate(
    OUT, pagesize=letter,
    topMargin=2*cm, bottomMargin=2*cm, leftMargin=2*cm, rightMargin=2*cm,
    title="BotCRM - Guia Operativa", author="BotCRM",
)
doc.build(story)
print(f"OK -> {OUT}")

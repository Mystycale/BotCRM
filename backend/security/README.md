# Carpeta de seguridad del backend

Esta carpeta es **interna del backend** y **nunca se sirve al frontend**. Contiene
el registro de IPs que activaron protecciones de fuerza bruta en el login.

Se monta como volumen en el `docker-compose.yml` (`./backend/security:/app/security`),
por lo que:
- Los datos **persisten** aunque se reinicie el contenedor.
- Podés **revisarla localmente** abriendo los archivos de esta carpeta.

## Archivos generados (no se versionan en git)

- **`blocked-ips.json`** — estado actual: cada IP que llegó a cooldown o bloqueo,
  con país, geolocalización aproximada (ciudad/región/lat/lon/ISP cuando se pudo
  resolver), número de intentos fallidos, nivel (`cooldown` / `banned`), hasta
  cuándo está penalizada, último user-agent y fechas.
- **`security-events.log`** — bitácora cronológica (append-only) de **todos** los
  eventos de login, con IP, país, ubicación y user-agent. Cada línea empieza con
  su nivel para poder diferenciarlos por color en el monitor:

  | Nivel      | Color    | Significado                                   |
  |------------|----------|-----------------------------------------------|
  | `VIEW`     | gris     | Alguien abrió la pantalla de login            |
  | `OK`       | verde    | Inicio de sesión exitoso                      |
  | `FAIL`     | amarillo | Intento de login fallido                      |
  | `COOLDOWN` | magenta  | La IP entró en cooldown (30 min)              |
  | `BAN`      | rojo     | La IP fue bloqueada (24 h)                    |

  Si el archivo supera 10 MB se rota automáticamente a `security-events.log.old`.

## Consola web de seguridad (recomendado) — http://localhost:5000

App web independiente del CRM, en el **puerto 5000, solo accesible localmente**
(mapeada a `127.0.0.1`, nunca se expone por el túnel de Cloudflare). Permite:

- Ver los **eventos de login en vivo**, coloreados por tipo (se refresca cada 2 s).
- Ver las **IPs bloqueadas / vigiladas** con país, geolocalización y estado.
- **Desbloquear** una IP con un botón.
- **Bloquear permanentemente** una IP con un botón (o escribiendo la IP a mano).

Abrí `http://localhost:5000` en el navegador de la máquina donde corre el stack.

## Monitor en terminal (CLI, alternativa)

Muestra el historial completo y luego sigue los eventos en vivo, coloreados.
Es de **solo lectura**: el backend sigue registrando en el archivo mientras mirás.

- **Windows:** click derecho en `monitor.ps1` → *Ejecutar con PowerShell*
  (o `powershell -ExecutionPolicy Bypass -File .\monitor.ps1`).
- **Linux / macOS:** `chmod +x monitor.sh` (una vez) y luego `./monitor.sh`.

## Reglas (configurables en el `.env`)

| Variable                   | Def.  | Efecto                                             |
|----------------------------|-------|----------------------------------------------------|
| `LOGIN_COOLDOWN_THRESHOLD` | 3     | Intentos fallidos para activar cooldown            |
| `LOGIN_COOLDOWN_MINUTES`   | 30    | Duración del cooldown                              |
| `LOGIN_BAN_THRESHOLD`      | 5     | Superarlo (>5) dispara el bloqueo largo            |
| `LOGIN_BAN_HOURS`          | 24    | Duración del bloqueo                               |
| `LOGIN_WINDOW_MINUTES`     | 60    | Ventana para contar intentos                       |

La geolocalización de país usa las cabeceras de Cloudflare (gratis); la ubicación
más detallada se resuelve best-effort contra ip-api.com y no bloquea el login.

# gbrain — segundo cerebro (MCP) para Hermes

[gbrain](https://github.com/garrytan/gbrain) es un "segundo cerebro": base de
conocimiento consultable con síntesis citada, grafo de conocimiento y búsqueda
híbrida (vector + keyword). No es un asistente conversacional por sí mismo: corre
como **servidor MCP**, y el front-end conversacional sigue siendo **Hermes** (por
Telegram como `@NadbortBot`).

**Flujo:** Telegram → Hermes (cliente MCP) → herramientas de gbrain → PGLite + embeddings.

- Modelo mental: Hermes "habla"; gbrain "recuerda y sintetiza".
- Caso de uso inicial: recordar tareas pendientes / de la próxima semana, guardándolas
  como páginas tipo `task` y consultándolas en lenguaje natural.

## Dónde vive cada cosa

| Ubicación | Qué |
|---|---|
| **Repo:** `docker/apps/gbrain/` | Dockerfile, entrypoint, docker-compose, `.env.example`, este README |
| **VPS:** `/root/gbrain-docker/` | Copia de los archivos de arriba + `.env` real (con la key) + `hermes-mcp.token` |
| **VPS:** `/root/.gbrain/` | **Datos persistentes** (volumen): `brain.pglite/` (la DB), `config.json`, tokens |

La app corre en el VPS; el repo solo versiona la definición del contenedor. El `.env`
real y el token **no** se versionan (ver `.gitignore`).

## Arquitectura / decisiones

- **Runtime:** Bun, aislado dentro del contenedor (imagen `oven/bun:slim`). El host
  **no** recibe Bun.
- **DB:** PGLite embebido (sin servidor Postgres). Datos en el volumen `/root/.gbrain`.
- **Embeddings + síntesis:** vía **OpenRouter**, reutilizando la MISMA
  `OPENROUTER_API_KEY` que ya usa Hermes. Modelo de embeddings:
  `openrouter:openai/text-embedding-3-small` (1536 dims, ~$0.02/1M tokens).
- **MCP:** HTTP en `http://127.0.0.1:3131/mcp` con **bearer token**. El server liga
  **solo loopback** (127.0.0.1) y el contenedor corre en `network_mode: host`, así que
  **no está expuesto a internet**; Hermes (también host network) lo alcanza por loopback.
- **Recursos capados:** `mem_limit: 1g`, `cpus: "1.5"` para que gbrain nunca ahogue a
  Hermes ni a los demás contenedores.

## Credenciales (dos, no confundir)

1. **`OPENROUTER_API_KEY`** → en `/root/gbrain-docker/.env` (inyectada al contenedor vía
   `env_file`). Es la misma key de OpenRouter que Hermes. Sirve para embeddings + síntesis.
2. **Bearer token de MCP** (`gbrain_...`) → en `/root/gbrain-docker/hermes-mcp.token`
   (chmod 600) y referenciado en `/root/.hermes/config.yaml` bajo `mcp_servers.gbrain.headers.Authorization`.
   Es la credencial con la que **Hermes** se autentica contra el MCP de gbrain.

## Cómo se conectó a Hermes

En `/root/.hermes/config.yaml` (el config de Hermes) se agregó:

```yaml
mcp_servers:
  gbrain:
    url: "http://127.0.0.1:3131/mcp"
    headers:
      Authorization: "Bearer gbrain_..."   # token de hermes-mcp.token
```

Luego `docker compose restart gateway` (o `/reload-mcp` en el chat). Verificar con:

```bash
ssh hetzner-vps
cd /root/hermes-agent
docker compose exec gateway hermes mcp list           # gbrain ✓ enabled
docker compose exec gateway hermes mcp test gbrain     # conecta + descubre ~94 tools
```

## ⚠️ Gotcha: PGLite es de conexión única + lock stale en contenedor

- PGLite permite **un solo proceso** abriendo la DB. Mientras `gbrain serve` corre, los
  comandos CLI (`gbrain auth`, `gbrain query`, `gbrain doctor`, …) **fallan** con
  "database is already open". Para usar el CLI: detén el contenedor primero, **o** usa
  las tools MCP (corren dentro del proceso serve, sin conflicto).
- gbrain registra el PID en `brain.pglite/.gbrain-lock`. Como en un contenedor el **PID 1
  siempre existe**, su chequeo de "sigue vivo" cree que otra instancia tiene la DB tras un
  reinicio no-limpio → **crash-loop**. Por eso el `entrypoint.sh` **borra el lock stale al
  arrancar** (seguro: en este diseño de un solo contenedor nunca hay holder concurrente).

### Ejecutar un comando CLI de gbrain (p.ej. crear otro token)

```bash
ssh hetzner-vps
cd /root/gbrain-docker
docker compose stop gbrain
rm -rf /root/.gbrain/brain.pglite/.gbrain-lock          # limpiar lock stale
docker run --rm -e HOME=/root -v /root/.gbrain:/root/.gbrain --entrypoint sh gbrain-local \
  -c 'export PATH=/root/.bun/bin:$PATH; gbrain auth list'   # <-- tu comando
docker compose up -d                                    # el entrypoint limpia el lock y arranca
```

## Consumo de recursos (estimado)

- **Disco:** imagen `oven/bun` + `node_modules` de gbrain ≈ 400–700 MB (capas de imagen);
  volumen `/root/.gbrain` crece con el contenido y sus vectores (tareas personales: MBs).
- **RAM:** reposo ≈ 150–300 MB; picos durante indexado / "dream cycle". Cap: 1 GB.
- **CPU:** baja en reposo; picos al indexar. Cap: 1.5 CPU.
- **Costo $ (lo que más pesa):** embeddings + síntesis vía OpenRouter por uso. El
  enriquecimiento continuo ("dream cycle", `gbrain dream` / `autopilot`) **no está
  activado** — actívalo solo si quieres, porque genera costo 24/7.

## Comandos útiles

```bash
ssh hetzner-vps
cd /root/gbrain-docker
docker compose ps
docker compose logs -f gbrain
curl -s http://127.0.0.1:3131/health        # {"status":"ok",...}
docker compose restart gbrain
```

## Actualizar a una versión nueva de gbrain

El `Dockerfile` instala gbrain desde el HEAD del repo oficial, así que un rebuild toma
la última versión:

```bash
ssh hetzner-vps
cd /root/gbrain-docker
docker compose build --no-cache
docker compose up -d
```

Para **fijar** una versión, cambia en el `Dockerfile`:
`bun install -g github:garrytan/gbrain#<commit>`.

## Recordatorios por Telegram (crons configurados)

gbrain guarda/consulta, pero no te escribe solo — para eso hay **crons de Hermes** que
consultan gbrain por MCP y entregan al DM de Telegram (`--deliver telegram:<chat_id>`,
tomado de `TELEGRAM_ALLOWED_USERS`, así que **no** hace falta `/sethome`).

### Diario — organizar el día

- **Job:** `Resumen diario de tareas` (id `41de4b20ea27`)
- **Schedule:** `0 7 * * *` → **todos los días 7:00 AM Colombia**. Desde 2026-07-24 los
  schedules se interpretan en `America/Bogota`, no en UTC (ver `hermes-agent/README.md`
  § Zona horaria).
- **Prompt (self-contained):** categoriza en 3 bloques (omite el vacío): **ATRASADAS**
  (fecha pasada y sin completar), **PARA HOY** (fecha = hoy) y **SIN FECHA** (tareas de la
  semana sin fecha) — para estas últimas te pregunta si quieres asignarlas a hoy, y puedes
  responder por Telegram para que Hermes las actualice en gbrain.

### Semanal — organizar la semana

- **Job:** `Recordatorio semanal de tareas` (id `2dc5cfd515a3`)
- **Schedule:** `0 7 * * 1` → **lunes 7:00 AM Colombia**
- **Prompt (self-contained):** resumen de las tareas de esta semana + la próxima (para
  planear o mover a la siguiente). Los lunes recibes este y el diario (roles distintos).

Gestión:

```bash
ssh hetzner-vps
cd /root/hermes-agent
docker compose exec gateway hermes cron list                 # ver jobs (diario + semanal)
docker compose exec gateway hermes cron run 41de4b20ea27      # disparar el diario como prueba
docker compose exec gateway hermes cron edit 41de4b20ea27 ... # cambiar horario/prompt
docker compose exec gateway hermes cron pause 2dc5cfd515a3    # pausar / resume / remove
```

Para cambiar la hora: los schedules ya están en **hora de Colombia** (Hermes tiene
`timezone: "America/Bogota"` en su `config.yaml`), así que se escriben tal cual. Ej.: lunes
8:00 AM Colombia = `0 8 * * 1` — **ya no** hay que sumarle 5 horas. Verifica con
`hermes cron list`: el `Next run` debe terminar en `-05:00`. Ver `hermes cron create --help`
para la sintaxis de schedule y `--deliver`.

## Acceder al dashboard/admin de gbrain (túnel SSH)

El puerto 3131 es loopback-only. Para verlo desde tu máquina:

```bash
ssh -L 3131:localhost:3131 hetzner-vps
# luego http://localhost:3131/health  (el /admin requiere el admin token)
```

## Estado de verificación (2026-07-24)

- ✅ Build e imagen `gbrain-local` OK.
- ✅ Contenedor `gbrain` corriendo; `/health` responde `ok` (engine pglite).
- ✅ Brain inicializado con embeddings `openrouter:openai/text-embedding-3-small`
  (misma key de OpenRouter). `capture` + `query` validados end-to-end.
- ✅ MCP conectado a Hermes: `hermes mcp list` → `gbrain ✓ enabled`; `hermes mcp test`
  → conecta (~94 tools).
- ✅ Prueba real vía Hermes: guardó una tarea (tipo `task`, fecha, estado) y la consultó
  de vuelta.
- ✅ Persistencia: la tarea sobrevive a `docker compose restart gbrain` (volumen).
- ✅ Reinicio robusto: el entrypoint limpia el lock stale → sin crash-loop.
- ✅ Recordatorio semanal por Telegram: cron `Recordatorio semanal de tareas`
  (`2dc5cfd515a3`, lunes 7:00 AM COT). Prueba entregada y confirmada por el
  usuario en Telegram.
- ✅ Resumen diario por Telegram: cron `Resumen diario de tareas` (`41de4b20ea27`, diario
  7:00 AM COT) — atrasadas / para hoy / sin fecha.
- ✅ Zona horaria COT (2026-07-24): `TZ=America/Bogota` en el `docker-compose.yml` de gbrain
  + `timezone` en el config de Hermes, para que "hoy" no salte de día a las 7 PM Colombia.
- ⏳ "Dream cycle" / autopilot: desactivado a propósito (control de costo).

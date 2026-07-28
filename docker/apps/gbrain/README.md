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
| **VPS:** `/root/gbrain-docker/` | Copia de los archivos de arriba + `.env` real (con la key) + `hermes-mcp.token` + `codex-mcp.token` |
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
2. **Bearer token de MCP** — uno **por agente consumidor** (no se comparten):
   - Hermes: `/root/gbrain-docker/hermes-mcp.token` (chmod 600), referenciado en
     `/root/.hermes/config.yaml` bajo `mcp_servers.gbrain.headers.Authorization`.
   - Codex: `/root/gbrain-docker/codex-mcp.token` (chmod 600), persistido como
     `GBRAIN_REMOTE_TOKEN` en `/root/.bashrc` (root) y referenciado en
     `/root/.codex/config.toml` bajo `mcp_servers.gbrain.bearer_token_env_var`.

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

## Conectar otros agentes MCP (ej. Codex CLI)

gbrain no está atado a Hermes — cualquier cliente MCP puede consultarlo. El patrón
general para agregar un agente nuevo:

1. **Mintear un token dedicado** para ese agente (no reusar el de Hermes — así se
   puede revocar uno sin afectar a los demás): ver "Ejecutar un comando CLI de
   gbrain" más abajo, con `gbrain auth create <nombre-del-agente>`.
2. **Wire del lado del agente.** gbrain trae ayuda nativa para esto:
   `gbrain connect http://127.0.0.1:3131/mcp --token <t> --agent <claude-code|codex|perplexity|generic>`
   — sin `--install` solo IMPRIME el bloque de config correcto (útil si `gbrain` y el
   agente no comparten filesystem/proceso, como aquí: `gbrain` vive dentro del
   contenedor y Codex en el host). Con `--install` (solo claude-code/codex) lo
   escribiría automáticamente, pero requiere el CLI de `gbrain` instalado en el mismo
   host que el agente — no es nuestro caso (Bun queda aislado en el contenedor a
   propósito, ver "Arquitectura").

### Codex CLI (instalado en el VPS, a nivel root)

Codex ya corre en el mismo host que gbrain, así que la conexión es directa por
loopback — sin túnel, sin exponer nada nuevo.

```bash
# 1) Mintear token dedicado "codex" (ver procedimiento completo mas abajo)
# 2) Persistir el token para que Codex lo lea en cada sesion
echo 'export GBRAIN_REMOTE_TOKEN=gbrain_...' >> /root/.bashrc
export GBRAIN_REMOTE_TOKEN=gbrain_...

# 3) Registrar el server con el propio comando de Codex (escribe ~/.codex/config.toml)
codex mcp add gbrain --url http://127.0.0.1:3131/mcp --bearer-token-env-var GBRAIN_REMOTE_TOKEN
```

Luego, en `/root/.codex/config.toml`, bajo `[mcp_servers.gbrain]`, agregar:

```toml
default_tools_approval_mode = "auto"
```

(gbrain es personal/de confianza — sin esto Codex pediría aprobación interactiva para
cada tool call de gbrain).

Verificar:

```bash
codex mcp list          # gbrain … enabled
codex mcp get gbrain    # confirma url + bearer_token_env_var
```

**Uso normal (interactivo):** corre `codex` y pídele que consulte gbrain — funciona
igual que con Hermes.

### ⚠️ Gotcha: la app de escritorio de Codex (conexión remota) NO hereda `.bashrc`

Si usas la **app de escritorio de ChatGPT/Codex** con un "Proyecto" apuntando a este VPS
(conexión remota tipo SSH, no una sesión interactiva tuya), lanza su propio demonio
`codex app-server` en el VPS — y ese proceso **no pasa por un shell interactivo**, así
que `export GBRAIN_REMOTE_TOKEN=...` en `/root/.bashrc` (que sí sirve para `ssh` +
`codex` a mano) **no lo ve**. Sin el token, la tool call a gbrain falla en silencio y
Codex puede "rodear" el problema preguntándole a Hermes en vez de llamar a gbrain
directamente — confuso, porque parece que funciona pero no está usando el MCP.

**Arreglo:** además de `.bashrc`, persistir el token en `/etc/environment` (sin
`export`, formato `KEY=value`) — lo carga `pam_env.so` en **toda** sesión SSH,
interactiva o no (confirmado activo en `/etc/pam.d/sshd` de este VPS):

```bash
echo "GBRAIN_REMOTE_TOKEN=$(cat /root/gbrain-docker/codex-mcp.token)" >> /etc/environment
```

Solo aplica a sesiones **nuevas**. El proceso `codex app-server` que ya esté corriendo
hay que reiniciarlo para que lo recoja:

```bash
ps aux | grep -iE 'codex app-server|codex-code-mode-host' | grep -v grep   # ver PIDs
kill -TERM <pids...>                                                       # sin systemd de por medio
# reconectar el proyecto hetzner-vps desde la app de escritorio → arranca un
# proceso nuevo, ahora con el token en su entorno.
```

Verificar que una sesión SSH nueva ya lo ve: `ssh hetzner-vps 'echo -n "$GBRAIN_REMOTE_TOKEN" | wc -c'`
(debe imprimir 71, la longitud del token — nunca lo imprimas completo en logs).

**⚠️ Limitación conocida — `codex exec` (modo headless):** en esta versión de Codex
(0.145.0) las llamadas MCP se auto-cancelan SIEMPRE en `codex exec`
("`user cancelled MCP tool call`"), sin importar `default_tools_approval_mode` — es un
bug abierto de Codex, no un problema de esta config
([openai/codex#24135](https://github.com/openai/codex/issues/24135)): en modo
no-interactivo no hay canal para aprobar la tool call, y Codex la cancela en vez de
auto-aprobarla. Confirmado con `codex mcp list`/`get` (wiring correcto) y con `--json`
(la llamada sí llega a gbrain, se cancela después). El único workaround documentado
hoy es `--dangerously-bypass-approvals-and-sandbox`, que quita el sandboxing de **toda**
la invocación (no solo de gbrain) — mismo nivel de riesgo que el `--yolo` de Hermes,
pero de alcance más amplio; úsalo solo si de verdad necesitas Codex 100% headless
(ej. un cron al estilo Hermes) y de forma deliberada, no como default.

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

## Coach de inglés (gbrain + hook de Hermes, 2026-07-26/27)

Segundo caso de uso sobre la misma base: cuando el señor escribe en inglés
(por Telegram u otra plataforma), se corrige con calidez y se guarda en
gbrain **todo** error detectado, para medir progreso real con el tiempo, no
solo corregir en el momento.

**Esto NO lo hace el agente conversacional de Hermes** (ver "por qué" más
abajo) — lo hace un **hook determinístico** que corre en paralelo a cada
mensaje entrante, independiente de lo que el agente decida hacer con ese
mensaje.

### Taxonomía cerrada de errores

`tiempo_verbal`, `preposicion`, `articulo`, `orden_palabras`, `concordancia`,
`colocacion`, `falso_amigo`, `calco_espanol`, `registro`, `forma_de_palabra`

Es una lista **cerrada y enumerada** a propósito: si se deja que el modelo
invente el nombre de la categoría, en pocas semanas aparecen variantes
distintas del mismo error (`verb tense`, `wrong tense`, `tiempo verbal`) y la
agregación por categoría se rompe silenciosamente.

### Tipos de página (informales, sin registrar en el schema pack)

Igual que `task` (ver más abajo — tampoco está en `gbrain-base-v2`, el schema
pack activo de 17 tipos formales), estos se guardan como páginas libres con
`type` en el frontmatter, sin pasar por `schema_apply_mutations`:

| Tipo | Slug | Quién la crea |
|---|---|---|
| `english_entry` | `ingles/entradas/<fecha-hora>-<sufijo>` | El hook, en cada mensaje en inglés del señor (incluso si no tiene errores — cuenta para la racha) |
| `english_error` | `ingles/errores/<fecha-hora>-<sufijo>-<NN>` | El hook, uno por cada error detectado (todos, no solo los mostrados en el chat) |
| `english_pattern` | `ingles/patrones/<categoria>` (fija, una por categoría, 10 en total) | Solo el cron semanal de los domingos (el agente, vía tool calls normales) |
| `english_vocab` | `ingles/vocabulario/<palabra>` | Pendiente de implementar (no lo hace el hook v1) |
| `english_snapshot` | `ingles/snapshots/<fecha>` | Solo el cron semanal |

`english_error` se enlaza (`add_link`) a su `english_entry` de origen y se
etiqueta (`add_tag`) con `ingles` + `ingles-<categoria>` — el tag de categoría
es lo que permite al cron semanal agregar sin depender de búsqueda difusa.

### Por qué terminó siendo un hook y no instrucciones en `SOUL.md`

Primer intento (2026-07-26): instrucciones en `SOUL.md` pidiéndole al agente
conversacional que, en el mismo turno, corrigiera 2-3 errores en el chat Y
capturara todos en gbrain en silencio. Probado en vivo con mensajes reales:

1. **v1** ("responde → corrige → captura al final"): la captura se saltaba
   cada vez que el mensaje sonaba a tarea real de trabajo en vez de práctica
   explícita — el modelo mostraba la corrección pero nunca llamaba
   `put_page`.
2. **v2** (se reordenó: captura primero, "tu turno no está completo si no
   llamaste put_page"): mejoró, pero seguía fallando ~1 de cada 5 mensajes
   — y específicamente en mensajes tipo "quiero aplicar a empresas..." el
   agente **abandonaba el protocolo por completo** y hasta intentó abrir un
   navegador para buscar portales de empleo reales, sin mencionar el inglés.
3. Se probó forzar un modelo más caro (`kimi-k2.7-code` en vez de
   `deepseek-v4-flash`) esperando mejor cumplimiento — **mismo % de fallos en
   captura y peor en corrección visible**. Confirmó que el problema no era la
   calidad del modelo sino la arquitectura: pedirle a la misma llamada que
   "actúe" y "recuerde una obligación de fondo" a la vez, y que gane la
   acción cuando el mensaje suena a un pedido real.

**Conclusión:** un paso que debe ocurrir siempre, sin depender del criterio
del modelo conversacional, no puede vivir dentro del prompt de ese modelo —
necesita ser infraestructura determinística. De ahí el hook.

### Arquitectura del hook

- **Repo:** `docker/apps/gbrain/english_coach_hook/` (`HOOK.yaml` + `handler.py`)
- **VPS:** `/root/.hermes/hooks/english-coach-capture/` (copia exacta, dueño `10000:10000`)
- **Evento:** `agent:start` (gateway hook de Hermes — ver
  `website/docs/user-guide/features/hooks.md` en el repo de Hermes) — se
  dispara con el mensaje crudo, **antes** de que el agente conversacional
  decida qué hacer. Corre dentro del mismo proceso Python del gateway (no es
  un contenedor ni proceso nuevo); no bloquea ni afecta la respuesta normal.
- **Filtro de idioma:** heurística local por lista de palabras (sin IA, sin
  dependencias) — si el mensaje no parece predominantemente inglés, se
  descarta gratis. Solo mensajes de plataformas de chat reales
  (`telegram`, `discord`, `slack`, `whatsapp`, `signal`, `teams`,
  `google_chat`) — se ignoran los eventos de `cron`/sistema.
- **Clasificación:** llamada directa a OpenRouter (`openai/gpt-4o-mini`,
  `response_format: json_object`, `temperature: 0`), **desacoplada del modelo
  de chat de Hermes** (`deepseek-v4-flash`/`opencode-go`) — esto es clave:
  al no competir con ninguna decisión de "actuar", esta llamada sí clasifica
  de forma confiable (validado end-to-end tras el fix, ver abajo).
- **Escritura a gbrain:** usa el SDK oficial `mcp` (ya instalado en el venv de
  Hermes, `/opt/hermes/.venv`) contra `http://127.0.0.1:3131/mcp`, con el
  mismo bearer token que usa Hermes (leído directo de
  `/opt/data/config.yaml`, sin duplicar el secreto).
- **Corrección visible:** el hook manda un mensaje aparte por la API de
  Telegram (`sendMessage`) con máximo 3 errores — independiente de lo que
  responda el agente principal a la tarea real del señor.
- **Credenciales:** lee `/opt/data/.env` y `/opt/data/config.yaml`
  directamente (no depende de variables de entorno heredadas del proceso).

### ⚠️ Gotcha: `Path.home()` no es `/opt/data` dentro de `docker exec`

Al probar el hook con `docker exec hermes python3 ...`, `Path.home()`
resuelve a `/root` (exec corre como root, `HOME=/root`), no a `/opt/data`
— aunque el proceso real del gateway sí tiene ese volumen como su hogar
efectivo. Con eso, `_get_credentials()` no encontraba nada y el hook se
saltaba en silencio (`skip: missing credentials` en el log). **Arreglo:**
usar la ruta fija `Path("/opt/data")` en vez de `Path.home()` — es el mount
point conocido y estable del volumen `~/.hermes`, sin importar qué usuario
ejecute el proceso.

### Validado end-to-end (2026-07-27)

Tras el fix de credenciales, prueba directa con el mensaje que **0/3 veces**
había funcionado por la vía del agente conversacional ("I want to apply to
companies who are looking for developers with my skills" / variantes):
el hook detectó y clasificó correctamente el error sutil `"companies who"` →
`"companies that"` (categoría `registro`) que el agente nunca había pescado,
y creó `english_entry` + 2 `english_error` correctamente enlazadas y
etiquetadas. Log en
`/root/.hermes/hooks/english-coach-capture/activity.log`.

### Crons (Hermes, ver `hermes-agent/README.md` § gestión de crons)

- **`Practica diaria de inglés`** (`5 7 * * *`, todos los días 7:05 AM COT,
  justo después del resumen de tareas de las 7:00 AM) — invita al señor a
  contar en inglés (texto o nota de voz) cómo piensa abordar el día. Dosis
  mínima: una frase cuenta. Nunca reprocha un día sin entrada.
- **`Reporte semanal de inglés`** (`0 18 * * 0`, domingos 6:00 PM COT) —
  agrega los `english_error` de la semana en `english_pattern` (por
  categoría, con estado `activo`/`mejorando`/`dominado`), calcula densidad de
  error aproximada, lista vocabulario pendiente de repaso y crea un
  `english_snapshot` para comparar semana a semana. Redacta el mensaje sin
  culpa, con un solo foco sugerido para la semana siguiente.

### Habito diario — reglas de diseño

- Dosis mínima ridícula: una frase = día cumplido (la frecuencia construye el
  hábito, no el volumen).
- Sin culpa: un día sin entrada nunca se señala como fallo.
- Alterna modalidad: texto y nota de voz, para practicar escritura y
  pronunciación/listening por igual.
- Captura todo, muestra poco: corregir 2-3 errores sostiene la motivación;
  gbrain recibe todos porque el valor está en el agregado, no en la
  corrección puntual.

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
- ✅ Codex CLI (root, mismo VPS) conectado por MCP: token dedicado `codex-mcp.token`,
  `codex mcp add` + `default_tools_approval_mode = "auto"`. `codex mcp list`/`get`
  confirman el wiring; llamada real a `get_brain_identity` llegó a gbrain (verificado
  con `--json`). Limitación conocida: `codex exec` (headless) auto-cancela las tool
  calls MCP — bug abierto de Codex (openai/codex#24135), no afecta el uso interactivo.
- ✅ Gotcha encontrado y resuelto (2026-07-28): el `codex app-server` que lanza la app de
  escritorio (conexión remota al VPS) no heredaba `GBRAIN_REMOTE_TOKEN` (no pasa por
  `.bashrc`). Persistido también en `/etc/environment` (vía `pam_env.so`, confirmado
  activo para sshd); demonio viejo terminado, sesión SSH nueva confirma el token visible.

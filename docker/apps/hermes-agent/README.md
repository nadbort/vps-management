# Hermes Agent

Agente de IA autónomo de Nous Research (aprende de la experiencia, crea sus propias
skills, se puede hablar por Telegram/Discord/Slack/WhatsApp/Signal/Email/CLI).

- Repo: https://github.com/NousResearch/hermes-agent
- Carpeta en el VPS: `/root/hermes-agent` (clon completo del repo — a diferencia de
  n8n/NPM, esta app necesita construir su propia imagen con `docker build .`)
- Proveedor LLM configurado: **OpenRouter** (una sola key da acceso a Claude, GPT,
  Gemini, etc.)
- Modelo por defecto: **`openai/gpt-4o-mini`** (barato — se cambió desde
  `anthropic/claude-opus-4.6` porque la cuenta de OpenRouter no tenía créditos
  suficientes para ese modelo; ver "Estado de verificación" al final)

## Cómo se desplegó

```bash
ssh hetzner-vps
cd /root
git clone https://github.com/NousResearch/hermes-agent.git hermes-agent
cd hermes-agent
cp .env.example .env && chmod 600 .env
# Se agregó al final de .env:
#   HERMES_UID=0
#   HERMES_GID=0
# (intento de alinear con root; en la práctica el usuario interno `hermes` del
# contenedor se queda en uid 10000 de todos modos — ver sección de "Dos archivos .env"
# más abajo, esto NO es donde va la API key)
docker compose build
docker compose up -d
```

## ⚠️ MUY IMPORTANTE: hay DOS archivos `.env` distintos, no confundirlos

Esto costó una vuelta de depuración — cualquier agente que retome esto debe
entenderlo antes de tocar credenciales:

| Archivo | Para qué sirve | Quién lo lee |
|---|---|---|
| `/root/hermes-agent/.env` | Sustitución de variables `${VAR}` **dentro de `docker-compose.yml`** (solo `HERMES_UID`, `HERMES_GID`, y si se descomentan, `TEAMS_*` / `GOOGLE_CHAT_*`) | El comando `docker compose` en el HOST, al momento de levantar contenedores |
| `/root/.hermes/.env` (= `HERMES_HOME/.env`, montado como `/opt/data/.env` dentro del contenedor) | **Todas las demás credenciales**: `OPENROUTER_API_KEY`, tokens de Telegram/Slack/etc, cualquier API key de proveedor LLM | La app Python de Hermes en tiempo de ejecución (`load_hermes_dotenv()`), dentro del contenedor |

**El `docker-compose.yml` de Hermes NO tiene `env_file: .env` ni reenvía las API keys
del `.env` del repo al contenedor.** Poner `OPENROUTER_API_KEY` solo en
`/root/hermes-agent/.env` (como se intentó al principio) **no funciona** — el proceso
del gateway nunca lo ve. Hay que ponerlo en `/root/.hermes/.env`:

```bash
ssh hetzner-vps
cat > /root/.hermes/.env <<'EOF'
OPENROUTER_API_KEY=sk-or-v1-...tu-key-real...
EOF
chown 10000:10000 /root/.hermes/.env
chmod 600 /root/.hermes/.env
cd /root/hermes-agent && docker compose restart
```

(El usuario interno del contenedor `hermes` corre como uid 10000, por eso el `chown` —
ver la nota de HERMES_UID abajo).

Para verificar que quedó bien tomada (esto SÍ dispara una carga fresca del dotenv,
a diferencia de `echo $OPENROUTER_API_KEY` en un `docker compose exec` suelto, que NO
lo muestra aunque esté bien configurado — cada `exec` es un proceso nuevo que no
hereda las variables que el proceso del gateway cargó en su propio `os.environ`):

```bash
docker compose exec gateway hermes status
```

Busca la sección `◆ API Keys` → `OpenRouter    ✓ sk-o...xxxx`.

## Nota sobre HERMES_UID/HERMES_GID

Se configuró `HERMES_UID=0` / `HERMES_GID=0` en `/root/hermes-agent/.env` siguiendo la
recomendación del propio `docker-compose.yml` ("Set HERMES_UID/GID to the host user
that owns ~/.hermes"). En la práctica, el usuario `hermes` dentro del contenedor se
quedó en **uid 10000** de todas formas (no se investigó a fondo por qué el remapeo no
tomó efecto — no bloquea el funcionamiento porque el host opera como root y tiene
acceso total sin importar el uid del archivo). Todos los archivos bajo `/root/.hermes`
quedan con dueño `10000:10000`.

## ⚠️ Parche local necesario: `# syntax=docker/dockerfile:1.7`

El `Dockerfile` oficial usa `COPY --chmod=a+rX,go-w . .` (notación simbólica). El
frontend de Dockerfile que usa por defecto Docker Engine 27.5.1 / buildx v0.20.0 /
BuildKit v0.18.2 en este servidor **no soporta chmod simbólico**, solo octal, y el
build falla con:

```
failed to solve: invalid chmod parameter: 'a+rX,go-w'. it should be octal string and between 0 and 07777
```

**Solución aplicada:** se agregó como primera línea del `Dockerfile` clonado:

```dockerfile
# syntax=docker/dockerfile:1.7
```

Esto le dice a BuildKit que descargue y use el frontend `docker/dockerfile:1.7` (que sí
soporta chmod simbólico) en lugar del bundleado por defecto.

**Importante para actualizaciones:** este parche vive solo en el clon local del VPS, no
en el repo oficial. Cada vez que se haga `git pull` para actualizar Hermes, hay que
volver a aplicarlo si `git pull` lo revierte (no debería, porque no está en upstream —
si upstream alguna vez agrega su propio `# syntax=`, este parche puede quitarse). Ver
sección "Actualizar" abajo.

## Zona horaria: Colombia (COT) en vez de UTC (2026-07-24)

**Síntoma:** el resumen diario decía "tareas de **hoy**" pero listaba las de *mañana*. El
VPS corre en `Etc/UTC` y Colombia es UTC−5, así que **desde las 7:00 PM COT el UTC ya está
en el día siguiente**. Hermes inyecta la fecha en el system prompt y evalúa los crons con
ese reloj → "hoy" saltaba de día a las 7 PM.

**No** se cambió la zona del host (`timedatectl`): otros contenedores (n8n, Jellyfin) ya
declaran su propio `TZ` y dependen de que el host siga en UTC. El arreglo es por-app.

### 1. `timezone` en el config de Hermes (lo que de verdad arregla el "hoy")

Hermes tiene una clave nativa de primer nivel en `/root/.hermes/config.yaml`. Afecta
**timestamps de logs, evaluación de crons y la hora inyectada en el system prompt**
(implementada en `hermes_time.py`):

```yaml
timezone: "America/Bogota"   # primera línea del config.yaml
```

Orden de resolución (de `hermes_time.py`): **1)** variable de entorno `HERMES_TIMEZONE`,
**2)** clave `timezone` del `config.yaml`, **3)** hora local del server. Un valor inválido
solo loguea un warning y cae al fallback — no tumba a Hermes. El valor se **cachea** al
primer uso, así que después de editarlo hay que `docker compose restart gateway`.

### 2. `TZ=America/Bogota` en el contenedor (coherencia de la shell)

Sin esto, el `config.yaml` arregla el prompt pero un `date` ejecutado por el agente en la
shell seguiría respondiendo UTC — o sea, el agente se contradiría a sí mismo. Se agregó
`- TZ=America/Bogota` al `environment` de **ambos** servicios (`gateway` y `dashboard`) en
`docker-compose.yml`.

⚠️ Igual que el pin de `# syntax=`, esta línea vive **solo en el clon del VPS** (no está en
upstream): si un `git pull` la revierte, hay que volver a ponerla. Ver "Actualizar" abajo.

### 3. Re-agendar los crons (paso fácil de olvidar)

Los schedules se interpretan contra el reloj configurado, así que al cambiar la zona
**cada cron se corre 5 horas**. Los dos jobs de gbrain estaban en `0 12 * * *` (12:00 UTC
= 7 AM COT) y hubieran empezado a dispararse a las 12:00 del **mediodía** COT. Se
reagendaron a `0 7 * * *` / `0 7 * * 1`.

De aquí en adelante los schedules se escriben en hora de Colombia, sin sumar 5.

### 4. ⚠️ Gotcha: reiniciar NO arregla las sesiones ya abiertas

Tras aplicar todo lo de arriba, Telegram **seguía diciendo que era mañana**. La razón es
otra, y es fácil perder tiempo aquí:

`build_system_prompt()` (en `agent/system_prompt.py`) se construye **una sola vez por
sesión**, se cachea en `agent._cached_system_prompt` y se **persiste en la columna
`system_prompt` de la tabla `sessions` de `~/.hermes/state.db`**. Solo se reconstruye
cuando algo llama a `invalidate_system_prompt()` — es decir, tras una **compresión de
contexto** o en una **sesión nueva**. Un `docker compose restart` **no** lo regenera.

La línea que queda congelada es literalmente `Conversation started: <fecha>`. La sesión de
Telegram nacida antes del arreglo tenía guardado `Saturday, July 25, 2026`. Encima, el
historial ya contenía respuestas del propio agente afirmando "hoy es sábado 25 de julio",
así que el modelo se autoconfirmaba leyendo su propia transcripción.

**Solución:** mandar **`/new`** (alias `/reset`) en el chat de Telegram — rota la sesión y
fuerza un prompt nuevo con la zona correcta. Puede pedir confirmación
(`_maybe_confirm_destructive_slash`). Diagnóstico:

```bash
ssh hetzner-vps && python3 - <<'EOF'
import sqlite3, re
c = sqlite3.connect('/root/.hermes/state.db')
for sid, sp in c.execute("select id, system_prompt from sessions where system_prompt is not null"):
    for m in re.findall(r'Conversation started:.*', sp or ''):
        print(sid, '->', m)
EOF
```

Regla general: **cualquier** cambio de config que deba reflejarse en el system prompt
(zona horaria, SOUL.md, USER.md, memoria) necesita sesión nueva o compresión, no solo
un restart.

### Verificación

```bash
ssh hetzner-vps && cd /root/hermes-agent
docker exec hermes date                              # → Fri Jul 24 23:05:34 -05 2026
docker compose exec -T gateway python3 -c \
  "import hermes_time; print(hermes_time.now(), hermes_time.get_timezone())"
docker compose exec -T gateway hermes cron list       # Next run debe terminar en -05:00
docker compose exec -T gateway hermes -z '¿Qué fecha es hoy?' --safe-mode
```

Confirmado end-to-end: a las 23:05 COT del 24-jul (= 04:05 UTC del 25-jul) el prompt del
agente reportaba `Friday, July 24, 2026` — antes decía July 25. Respaldo del config previo
en `/root/.hermes/config.yaml.bak-tz`.

## Servicios (`docker-compose.yml` del repo, modificado con el syntax pin y `TZ`)

| Servicio | Contenedor | Red | Notas |
|---|---|---|---|
| `gateway` | `hermes` | `network_mode: host` | El agente en sí — gateways de mensajería, cron, etc. |
| `dashboard` | `hermes-dashboard` | `network_mode: host`, bind `127.0.0.1:9119` | Panel web. **Nunca exponer a `0.0.0.0`** — guarda API keys. |

Datos persistentes: `~/.hermes` en el host (o sea `/root/.hermes`) montado a
`/opt/data` dentro del contenedor.

## Acceder al dashboard (túnel SSH — el puerto NO está expuesto a internet)

Desde tu máquina local:

```bash
ssh -L 9119:localhost:9119 hetzner-vps
```

Y abrir `http://localhost:9119` en el navegador mientras el túnel esté activo.

## Comandos útiles

```bash
ssh hetzner-vps
cd /root/hermes-agent

docker compose ps                 # estado de los servicios
docker compose logs -f gateway    # logs del agente
docker compose exec gateway hermes setup   # asistente de configuración (modelo, gateways de mensajería, etc.)
docker compose restart
```

## Actualizar a una versión nueva del repo

```bash
ssh hetzner-vps
cd /root/hermes-agent
git pull
grep -q '^# syntax=docker/dockerfile:1.7' Dockerfile || sed -i '1i # syntax=docker/dockerfile:1.7' Dockerfile
# Re-aplicar TZ si el pull revirtió el docker-compose.yml (ver § Zona horaria)
grep -q 'TZ=America/Bogota' docker-compose.yml || \
  sed -i 's|^      - HERMES_GID=${HERMES_GID:-10000}|      - HERMES_GID=${HERMES_GID:-10000}\n      - TZ=America/Bogota|' docker-compose.yml
docker compose config -q      # validar antes de construir
docker compose build
docker compose up -d
```

## Agregar una plataforma de mensajería (Telegram, Discord, etc.)

Editar **`/root/.hermes/.env`** (NO el `.env` del repo — ver la sección de arriba) y
agregar la variable correspondiente (por ejemplo `TELEGRAM_BOT_TOKEN=...`), luego:

```bash
cd /root/hermes-agent && docker compose restart gateway
```

Ver `/root/hermes-agent/.env.example` (la plantilla del repo, no el `.env` real) para
la lista completa de variables por plataforma. Excepción: Microsoft Teams y Google
Chat sí están cableados directamente en `docker-compose.yml` (`TEAMS_*`,
`GOOGLE_CHAT_*`) — para esas dos plataformas basta con descomentar las líneas en
`docker-compose.yml` y poner los valores en `/root/hermes-agent/.env`.

## Voz (TTS): Kokoro-82M vía OpenRouter (2026-07-24)

Se configuró texto-a-voz para que Hermes pueda responder con nota de voz en
Telegram (además del texto, que siempre se manda).

### Por qué NO se usó el proveedor nativo `tts.provider: openai` con `base_url` a OpenRouter

El endpoint de audio de OpenRouter (`https://openrouter.ai/api/v1/audio/speech`,
compatible con la API de OpenAI) es una opción tentadora porque Hermes ya trae
un proveedor `openai` con `base_url` configurable. Pero para Telegram, Hermes
siempre pide `response_format: "opus"` cuando el proveedor es `openai` (para
producir directamente el `.ogg` de la burbuja de voz) — y el endpoint de
OpenRouter **solo acepta `mp3` o `pcm`**, nunca `opus` (probado con curl: pedir
`opus` devuelve `400 ZodError`). Ese camino rompe siempre en Telegram.

### Solución: proveedor de tipo `command`

Se usó el mecanismo de "Custom command providers" que Hermes expone para
motores de TTS no soportados nativamente (ver
`website/docs/user-guide/features/tts.md`). Se creó:

- **`/root/.hermes/scripts/kokoro_tts.py`** (dueño `10000:10000`, igual que el
  resto de `~/.hermes`): recibe `(input_path, output_path, voice)`, llama al
  endpoint de OpenRouter pidiendo `response_format: "mp3"` (que sí soporta) y
  usa `OPENROUTER_API_KEY` — la misma key que ya usa el modelo de chat,
  cargada por Hermes desde `/root/.hermes/.env` (no hizo falta agregar ninguna
  key nueva).
- En **`/root/.hermes/config.yaml`**, bloque `tts:` con `provider: kokoro` y
  `providers.kokoro` apuntando a ese script, `voice_compatible: true` para que
  Hermes convierta el mp3 a Opus/OGG con `ffmpeg` (el binario ya está dentro
  del contenedor) y entregue burbuja de voz nativa en Telegram, no un archivo
  adjunto.
- Modelo: `hexgrad/kokoro-82m` en OpenRouter — 8 idiomas, voz por defecto
  `em_alex` (masculina, español) elegida para calzar con la persona de
  mayordomo de `SOUL.md`. Precio ínfimo (`$0.00000062` por carácter según
  `GET /api/v1/models?output_modalities=speech`).

```yaml
tts:
  provider: kokoro
  providers:
    kokoro:
      type: command
      command: "python3 /opt/data/scripts/kokoro_tts.py {input_path} {output_path} {voice}"
      voice: em_alex
      output_format: mp3
      voice_compatible: true
      timeout: 60
      max_text_length: 4000
```

### Verificado end-to-end (2026-07-24)

```bash
docker compose exec gateway hermes -z 'Usa la herramienta text_to_speech para decir: ...' --safe-mode
```

Generó `/opt/data/cache/audio/tts_*.ogg`; confirmado con `ffprobe` →
`codec_name=opus`, `format_name=ogg`. Listo para burbuja de voz en Telegram.

### Limpieza de texto antes de sintetizar (2026-07-25)

Kokoro leía literalmente los `@` de menciones/emails y los emojis (el
fonemizador no sabe qué hacer con ellos y los "pronuncia"). Se agregó
`clean_text_for_tts()` en `~/.hermes/scripts/kokoro_tts.py`, que corre sobre
el texto **antes** de mandarlo a OpenRouter (Hermes no limpia nada por su
cuenta para el `text_to_speech` tool síncrono — el único strip de markdown
que trae, `_strip_markdown_for_tts` en `tools/tts_tool.py`, es exclusivo del
streaming por voz de la CLI con ElevenLabs, no se usa acá):

- Quita markdown que se leería mal: negrita/cursiva, code fences/inline code,
  links (`[texto](url)` → `texto`), headers `#`, bullets `-`/`*`/`+`.
- Quita menciones `@usuario` (regex con lookbehind negativo para no comerse
  el `@` de un email pegado a una palabra — probado explícitamente con
  `test@ejemplo.com`, que antes del fix se comía el dominio y quedaba
  `test.com`).
- Cualquier `@` restante (el de un email) se reemplaza por `" arroba "`.
- Quita emojis y pictogramas (rangos Unicode `\U0001F1E6-\U0001F1FF`,
  `\U0001F300-\U0001FAFF`, `\U00002600-\U000027BF`, `\U0001F000-\U0001F0FF`,
  `\U00002B00-\U00002BFF`, más variation-selector-16 y zero-width-joiner).

Esto solo afecta al audio — el mensaje de texto que llega a Telegram se
manda sin tocar, con emojis y formato intactos.

### Activar respuesta con voz en Telegram

Por defecto Hermes solo manda texto. El modo de voz es por-chat y se controla
con comandos de barra dentro de la conversación de Telegram con el bot (se
guarda en `~/.hermes/gateway_voice_mode.json`, sobrevive reinicios):

```
/voice tts     Responde con voz Y texto en todos los mensajes
/voice on      Responde con voz solo cuando el señor manda una nota de voz
/voice off     Solo texto (default)
/voice status  Ver el modo actual
```

No hay una opción global en `config.yaml` para que el modo "todos los
mensajes" (`all`) sea el default de fábrica — solo `voice.auto_tts` (que
afecta el modo `voice_only`, es decir, autoresponder con voz cuando el
mensaje entrante ya es una nota de voz). Para "voz en cada respuesta" hay que
mandar `/voice tts` una vez por chat.

## Voz (STT): transcripción de notas de voz con Whisper vía OpenRouter (2026-07-26)

Se configuró Hermes para que transcriba las notas de voz entrantes (Telegram,
Discord, WhatsApp, Slack, Signal) usando Whisper a través de OpenRouter, en vez
del Whisper local (`faster-whisper`) que trae por defecto.

### Por qué no se usó `stt.provider: openai` con `base_url` a OpenRouter

Hermes trae proveedores STT nativos (`local`, `groq`, `openai`, `mistral`,
`xai`, `elevenlabs`, `deepinfra`) pero **no** un proveedor `openrouter` de
primera clase (hay un issue abierto — y cerrado sin implementar —
[`NousResearch/hermes-agent#24415`](https://github.com/NousResearch/hermes-agent/issues/24415)
pidiendo justamente esto). La alternativa de apuntar el proveedor nativo
`openai` a `base_url: https://openrouter.ai/api/v1` funcionaría, pero exige
duplicar la API key de OpenRouter en texto plano dentro de `config.yaml`
(`stt.openai.api_key`) porque la ruta que lee la key desde variables de
entorno (`VOICE_TOOLS_OPENAI_KEY`/`OPENAI_API_KEY`) ignora cualquier
`base_url` personalizado y siempre pega contra la OpenAI real. Para no
duplicar el secreto (que ya vive en `/root/.hermes/.env` como
`OPENROUTER_API_KEY`, usado también por el chat y por Kokoro TTS), se optó
por el mismo mecanismo de "Custom command providers" que ya se usó para TTS.

### Solución: proveedor STT de tipo `command`

- **`/root/.hermes/scripts/openrouter_stt.py`** (dueño `10000:10000`, igual
  que el resto de `~/.hermes`): recibe `(input_path, output_path)`, lee el
  audio, llama a `POST https://openrouter.ai/api/v1/audio/transcriptions`
  (endpoint compatible con la API de Whisper de OpenAI) con
  `model: openai/whisper-1` y la misma `OPENROUTER_API_KEY` heredada del
  entorno del proceso de Hermes — no hizo falta agregar ninguna key nueva.
  Usa solo `urllib` de la librería estándar (sin dependencias nuevas en el
  contenedor).
- **No se fuerza el parámetro `language`**: Whisper detecta el idioma de
  origen automáticamente, así que la misma configuración transcribe tanto
  notas de voz en inglés como en español sin tocar nada por chat.
- En **`/root/.hermes/config.yaml`**, bloque `stt:` con `provider: openrouter`
  y `providers.openrouter` apuntando al script:

```yaml
stt:
  provider: openrouter
  providers:
    openrouter:
      type: command
      command: "python3 /opt/data/scripts/openrouter_stt.py {input_path} {output_path}"
      format: txt
      timeout: 120
```

- Backup del config previo en `/root/.hermes/config.yaml.bak-stt` (la edición
  se hizo con PyYAML dentro del contenedor para no romper el YAML, lo que
  reescribe el archivo completo y pierde los comentarios `#` que tuviera,
  aunque conserva todos los valores).

### Verificado end-to-end (2026-07-26)

Se mandó `/new` en el chat de Telegram con el bot (rota la sesión) y luego
una nota de voz de prueba — transcrita e inyectada correctamente como texto
en la conversación.

## Estado de verificación (2026-07-12)

- ✅ Build exitoso (con el parche de syntax).
- ✅ Contenedores `hermes` y `hermes-dashboard` corriendo.
- ✅ Dashboard responde `HTTP 200` en `127.0.0.1:9119`.
- ✅ `hermes status` confirma la key de OpenRouter detectada y válida.
- ✅ Primera prueba con `anthropic/claude-opus-4.6` (modelo por defecto original del
  repo) devolvió `HTTP 402: This request requires more credits...` — la cuenta de
  OpenRouter del usuario no tenía saldo suficiente para ese modelo (hasta 128k tokens
  de contexto). No era un problema de configuración, solo de créditos.
- ✅ Se cambió el modelo por defecto a **`openai/gpt-4o-mini`** editando directamente
  `/root/.hermes/config.yaml` (`model.default`), ya que `hermes model` es un wizard
  interactivo sin flags para setearlo de forma no interactiva:
  ```bash
  sed -i 's|^  default: anthropic/claude-opus-4.6|  default: openai/gpt-4o-mini|' /root/.hermes/config.yaml
  cd /root/hermes-agent && docker compose restart gateway
  ```
- ✅ Prueba end-to-end con la config por defecto (sin pasar `--model`/`--provider`):
  `docker compose exec gateway hermes -z "..." --safe-mode` → respondió correctamente.
- Si más adelante se cargan créditos y se quiere volver a un modelo más potente
  (Claude, GPT-4o completo, etc.), repetir el mismo `sed` con el modelo deseado, o
  correr `docker compose exec -it gateway hermes model` para el wizard interactivo.
- ✅ **Telegram conectado y probado** (2026-07-12) — bot `@NadbortBot`. Se agregaron
  `TELEGRAM_BOT_TOKEN` y `TELEGRAM_ALLOWED_USERS` (solo el ID del usuario dueño del
  VPS) en `/root/.hermes/.env`, se hizo `docker compose restart gateway`, y se
  confirmó con `hermes status` → `Messaging Platforms: Telegram ✓ configured` +
  mensaje real recibido y respondido en Telegram.
- ⏳ Discord/WhatsApp/Signal/Slack/Email: no configurados todavía.

# Hermes Agent

Agente de IA autónomo de Nous Research (aprende de la experiencia, crea sus propias
skills, se puede hablar por Telegram/Discord/Slack/WhatsApp/Signal/Email/CLI).

- Repo: https://github.com/NousResearch/hermes-agent
- Carpeta en el VPS: `/root/hermes-agent` (clon completo del repo — a diferencia de
  n8n/NPM, esta app necesita construir su propia imagen con `docker build .`)
- Proveedor LLM configurado: **DeepSeek** (API directa, desde 2026-09-03 — antes
  pasaba por el gateway `opencode-go`; antes de eso, OpenRouter. Ver sección
  "Modelo/proveedor LLM: migración de opencode-go a la API directa de DeepSeek"
  más abajo para el historial completo)
- Modelo por defecto: **`deepseek-v4-flash`**. Alias `potente`: `deepseek-v4-pro`.
  `OPENROUTER_API_KEY` sigue configurada y en uso para TTS/STT (ver secciones de
  Voz más abajo), no para el chat principal.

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

## Voz (TTS): Kokoro-82M vía OpenRouter (2026-07-24) — ⚠️ reemplazado, ver sección siguiente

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

## Voz (TTS): migración de Kokoro-82M a Qwen-Audio-3.0-TTS Flash (2026-07-27) — ⚠️ reemplazado, ver sección siguiente

Se cambió el modelo de TTS a petición del usuario, de `hexgrad/kokoro-82m` a
**`qwen/qwen-audio-3.0-tts-flash`** (Alibaba, vía la misma DashScope Speech
Synthesizer API expuesta en OpenRouter). El mecanismo sigue siendo el mismo
"Custom command provider" de Hermes descrito arriba — solo cambió el script y
el bloque `tts.providers` de `config.yaml`.

### Mismo gotcha de formato que con Kokoro

Antes de tocar nada se probó directamente contra
`POST https://openrouter.ai/api/v1/audio/speech` con
`model: qwen/qwen-audio-3.0-tts-flash` pidiendo los cuatro `response_format`
que Hermes podría pedir:

| `response_format` | Resultado |
|---|---|
| `mp3` | `HTTP 200`, audio válido (ID3 + LAME) |
| `pcm` | `HTTP 200`, audio crudo válido |
| `opus` | `HTTP 400 ZodError` |
| `wav` | `HTTP 400 ZodError` |

Igual que con Kokoro, el endpoint de audio de OpenRouter **solo acepta `mp3`
o `pcm`** sin importar qué formatos soporte el modelo subyacente de forma
nativa (el issue nativo de Hermes para Qwen-Audio-3.0-TTS,
[`NousResearch/hermes-agent#68538`](https://github.com/NousResearch/hermes-agent/issues/68538),
sí habla de Opus nativo — pero eso es para una implementación de proveedor
nativo hablando directo con DashScope, no aplica pasando por el endpoint
OpenAI-compatible de OpenRouter). Se mantuvo `response_format: "mp3"` +
`voice_compatible: true` para que Hermes siga convirtiendo a Opus/OGG con
`ffmpeg` y entregue burbuja de voz nativa en Telegram.

### Cambios aplicados

- **`/root/.hermes/scripts/qwen_tts.py`** (dueño `10000:10000`, mismos
  permisos que `kokoro_tts.py`): copia de `kokoro_tts.py` con `DEFAULT_MODEL
  = "qwen/qwen-audio-3.0-tts-flash"` y `DEFAULT_VOICE = "loongjohn"`. La
  función `clean_text_for_tts()` (markdown, menciones, emojis) se dejó
  igual — el problema que resolvía (fonemizador leyendo `@`/emojis/markdown
  literalmente) no es específico de Kokoro. Copia versionada en
  `docker/apps/hermes-agent/scripts/qwen_tts.py` de este repo.
- **`/root/.hermes/config.yaml`**, bloque `tts:` → `provider: qwen` (antes
  `kokoro`) y nuevo `providers.qwen` apuntando al script nuevo. El bloque
  `providers.kokoro` **se dejó intacto** (no se borró `kokoro_tts.py` del
  VPS) para poder revertir con un solo cambio de `provider:` si hiciera
  falta. Backup del config previo en `/root/.hermes/config.yaml.bak-qwen-tts`.
- Voz: **`loongjohn`**. El modelo trae solo dos voces en el tier Flash vía
  OpenRouter (`loongjohn`, `longanhuan_v3.6`) — no hay tabla oficial de
  género/idioma por voz en la ficha de OpenRouter, se eligió `loongjohn` por
  ser la voz por defecto documentada (análoga a la elección de `em_alex` en
  Kokoro) y porque Qwen-Audio-3.0-TTS es multilingüe (16 idiomas incluyendo
  español) por diseño, no por voz dedicada por idioma. Si la voz no calza
  bien con la persona de mayordomo de `SOUL.md`, la alternativa es
  `longanhuan_v3.6` (cambiar `voice:` en `providers.qwen` y `docker compose
  restart gateway`).

### Verificado end-to-end (2026-07-27)

```bash
docker compose exec gateway hermes -z 'Usa la herramienta text_to_speech para decir: ...' --safe-mode
```

Generó un `.ogg`; confirmado con `ffprobe` → `codec_name=opus`,
`format_name=ogg`, audio de duración coherente con el texto. Falta probar en
una nota de voz real de Telegram (`/voice tts`) para evaluar la calidad de la
voz en español en producción — la verificación de arriba solo confirma que
la tubería técnica (OpenRouter → mp3 → ffmpeg → Opus/OGG) funciona.

## Voz (TTS): condensar el texto antes de sintetizarlo, para gastar menos en la API (2026-07-27)

Pedido del usuario: que la voz responda más directo y puntual que el texto
completo, para ahorrar en el consumo de la API de TTS (se cobra por
caracter/token de audio, mucho más caro que un modelo de texto barato). El
texto que se manda al chat no cambia — solo lo que se sintetiza.

### Por qué no se resolvió a nivel de prompt (SOUL.md) ni a nivel de Hermes

La primera idea — decirle al agente "cuando vayas a responder con voz, sé
breve" — no funciona porque **el agente no tiene forma de saber, desde el
contexto de la conversación, si el chat actual tiene `/voice tts` o `/voice
on` activado**: ese estado vive en `~/.hermes/gateway_voice_mode.json`, del
lado del gateway, y no se inyecta en el system prompt (comprobado
revisando `agent/system_prompt.py` y `agent/prompt_builder.py` — cero
menciones a `voice_mode`/`auto_tts`).

En el código del gateway (`gateway/run.py`, `_send_voice_reply` /
`_should_send_voice_reply`, y el path análogo en
`gateway/platforms/base.py` para auto-TTS al responder una nota de voz
entrante) Hermes **manda automáticamente la respuesta de texto completa**
(limpiada de markdown, truncada a 4000 caracteres) al proveedor de TTS
configurado, cada vez que el modo de voz del chat está activo — a menos que
el propio agente ya haya llamado la herramienta `text_to_speech` en ese
turno (hay un chequeo de dedup, `has_agent_tts`, que en ese caso deja pasar
lo que el agente ya generó). Arreglar esto "bien" implicaría parchear
`gateway/run.py` (archivo grande y sensible del core de mensajería, no un
one-liner como el pin de `# syntax=` o el `TZ` — se perdería en cada `git
pull` y habría que revalidarlo cada vez). Se descartó por riesgo/beneficio.

### Solución: condensar dentro de nuestro propio script de TTS

Como Hermes le entrega el texto a sintetizar a `qwen_tts.py` sin importar
qué disparó la síntesis (auto-TTS del framework o llamada explícita del
agente), la condensación se metió **ahí**, después de `clean_text_for_tts()`
y antes de armar el request de audio:

- Si el texto ya limpio mide `<= 220` caracteres (~1-2 frases), se manda tal
  cual — no vale la pena otra llamada de red.
- Si es más largo, se hace una llamada a
  `POST https://openrouter.ai/api/v1/chat/completions` con
  **`qwen/qwen3-8b`** (barato: ~$0.0000005/token, elegido solo por precio —
  no tiene que ver con que el TTS también sea Qwen) pidiéndole reescribir el
  mensaje en el mismo idioma y el mismo tono formal de mayordomo, reducido a
  1-3 frases directas. El resultado (con comillas envolventes despojadas por
  si el modelo las agrega) es lo que se sintetiza.
- Si la llamada de condensación falla por cualquier motivo (red, formato de
  respuesta inesperado, etc.), se cae de vuelta al texto completo — nunca se
  bloquea la generación de audio por un fallo en este paso.
- `providers.qwen.timeout` en `config.yaml` se subió de `60` a `90` para
  dar margen a las dos llamadas de red en serie (condensar + sintetizar).

### Verificado end-to-end (2026-07-27)

Se le pidió al agente sintetizar un texto de prueba de ~620 caracteres (6
oraciones) **indicándole explícitamente que no lo resumiera él mismo y lo
pasara tal cual a la herramienta**, para aislar que la condensación viene
del script y no de que el LLM ya decidiera acortar. El `.ogg` resultante
midió **18.4 s** (`ffprobe -show_entries format=duration`) — muy por debajo
de los ~45-50 s que tomaría leer el texto completo a ritmo normal, y sin
ningún `TTS condensation failed` en `docker compose logs gateway`, señal de
que la condensación corrió sin errores.

## Voz (TTS): migración de Qwen-Audio-3.0-TTS Flash a Grok Voice TTS 1.0 (2026-07-27)

Segundo cambio de modelo de TTS en el mismo día, a petición del usuario: de
`qwen/qwen-audio-3.0-tts-flash` a **`x-ai/grok-voice-tts-1.0`** (xAI, vía
OpenRouter), buscando que la voz suene bien tanto en español como en inglés
— relevante porque Hermes ya habla los dos idiomas con el señor (persona de
mayordomo en español + el coach de inglés, ver más abajo). El mecanismo de
"Custom command provider" y el pre-pass de condensación de texto (ver
sección anterior) se mantienen intactos — solo cambia el script y el bloque
`tts.providers` de `config.yaml`.

### Por qué este modelo

La ficha de OpenRouter para `x-ai/grok-voice-tts-1.0` documenta **20+
idiomas con detección automática de idioma** y 5 voces integradas (`eve`,
`ara`, `rex`, `sal`, `leo`) — a diferencia de Qwen-Audio-3.0-TTS Flash, que
en el tier Flash vía OpenRouter solo trae 2 voces sin garantía documentada
de calidad pareja en español e inglés. No se pudo verificar de oído la
calidad real de cada idioma en este entorno (sin reproductor de audio) —
solo que la síntesis se completa con éxito para texto en ambos idiomas (ver
"Verificado end-to-end" abajo). Si el señor nota que un idioma suena peor
que el otro, hay que probar las otras 4 voces.

### Mismo gotcha de formato, otra vez

Se repitió la prueba directa contra
`POST https://openrouter.ai/api/v1/audio/speech` con
`model: x-ai/grok-voice-tts-1.0` para los mismos 4 `response_format`:

| `response_format` | Resultado |
|---|---|
| `mp3` | `HTTP 200`, audio válido |
| `pcm` | `HTTP 200`, audio crudo válido |
| `opus` | `HTTP 400 ZodError` |
| `wav` | `HTTP 400 ZodError` |

Confirma que la restricción de `opus`/`wav` es del endpoint de audio de
OpenRouter en general, no de un modelo en particular (ya van tres modelos
distintos —Kokoro, Qwen, Grok— con el mismo resultado). Se mantiene
`response_format: "mp3"` + `voice_compatible: true` para la conversión a
Opus/OGG vía `ffmpeg`.

### Cambios aplicados

- **`/root/.hermes/scripts/grok_tts.py`** (dueño `10000:10000`, mismos
  permisos que los scripts anteriores): copia de `qwen_tts.py` —
  `clean_text_for_tts()` y `condense_for_speech()` sin cambios— con
  `DEFAULT_MODEL = "x-ai/grok-voice-tts-1.0"` y `DEFAULT_VOICE = "leo"`.
  Copia versionada en `docker/apps/hermes-agent/scripts/grok_tts.py` de este
  repo.
- **`/root/.hermes/config.yaml`**, bloque `tts:` → `provider: grok` (antes
  `qwen`) y nuevo `providers.grok`, con `timeout: 90` desde el inicio (ya se
  sabía del cambio anterior que hacen falta ~90s para condensar + sintetizar
  en serie). Los bloques `providers.kokoro` y `providers.qwen` **se dejaron
  intactos** para poder revertir con un solo cambio de `provider:`. Backup
  del config previo en `/root/.hermes/config.yaml.bak-grok-tts`.
- Voz: **`leo`**. Elegida sin poder escuchar audio en este entorno — el
  nombre y el tono (descrito externamente como "authoritative") calzan mejor
  con la persona de mayordomo formal de `SOUL.md` que `eve` (el default
  documentado de xAI, descrito como "energetic"), pero es una elección sin
  verificación real de oído. Si no calza, alternativas: `eve`, `ara`, `rex`,
  `sal` (cambiar `voice:` en `providers.grok` y `docker compose restart
  gateway`).

### Verificado end-to-end (2026-07-27)

```bash
docker compose exec gateway hermes -z 'Usa la herramienta text_to_speech dos veces: una en español, otra en inglés...' --safe-mode
```

Generó dos `.ogg` (uno por idioma); ambos confirmados con `ffprobe` →
`codec_name=opus`, `format_name=ogg`, duraciones de ~4s coherentes con
frases cortas. Sin errores en `docker compose logs gateway`. Falta que el
señor confirme de oído, en Telegram, que la voz `leo` suena bien en los dos
idiomas — la verificación técnica de arriba solo confirma que la tubería
(OpenRouter → mp3 → ffmpeg → Opus/OGG) funciona para ambos.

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

## ⚠️ Se perdió la config de STT + causa raíz: `HERMES_UID=0` deja al gateway sin acceso a su propio home (2026-07-27/28)

El señor reportó que el STT "no está funcionando como ayer". Al revisar
`/root/.hermes/config.yaml`, el bloque `stt.provider: openrouter` +
`stt.providers.openrouter` de la sección anterior **había desaparecido por
completo** — de vuelta a los defaults de fábrica (`local`/`openai` sin
`provider:` explícito) — y el script `/root/.hermes/scripts/openrouter_stt.py`
ya no existía en disco. Tampoco existía el backup
`config.yaml.bak-stt` que la sección anterior dice haber creado. No se pudo
determinar el momento exacto ni el mecanismo preciso que lo borró, pero la
causa raíz encontrada más abajo es la sospechosa más probable.

### Restauración del STT

Como no se conservó el código original de `openrouter_stt.py` (el README
solo documentaba su comportamiento, no el archivo), se reescribió desde cero
siguiendo la misma descripción: multipart/form-data a
`POST https://openrouter.ai/api/v1/audio/transcriptions` con
`model: openai/whisper-1`, usando solo `urllib` de la librería estándar.
Verificado primero con `curl` directo (subida multipart de un audio de
prueba) y luego end-to-end con un **round-trip**: se generó un audio con
`text_to_speech` a partir de una frase conocida, se transcribió con
`transcribe_audio()` (llamado directo en Python, cargando el dotenv real vía
`hermes_cli.env_loader.load_hermes_dotenv()` para tener la API key en
`os.environ` igual que el proceso real) y el texto transcrito coincidió
exactamente con el original — confirmando `'provider': 'openrouter'` en el
resultado. Config restaurado con `stt.provider: openrouter` +
`stt.providers.openrouter`, backup en
`/root/.hermes/config.yaml.bak-stt-restore`.

### Causa raíz encontrada de pura casualidad: permisos rotos en `/root/.hermes`

Al revisar logs tras el restart tocó algo mucho más serio, sin relación
directa con STT: `docker compose logs gateway` mostraba
`ERROR cron.scheduler_provider: Cron tick error: [Errno 13] Permission
denied: '/opt/data/cron'`, `PermissionError: ... '/opt/data/auth.json'` y
`gateway.run: kanban dispatcher: tick failed` — es decir, **el cron
(incluidos los recordatorios diarios/semanales de tareas de gbrain) y el
archivo de autenticación llevaban rato fallando en silencio**, sin relación
con el STT.

Diagnóstico: `/root/hermes-agent/.env` tiene desde el 12 de julio
`HERMES_UID=0` / `HERMES_GID=0` (ver § "Nota sobre HERMES_UID/HERMES_GID"
más arriba — un intento original de alinear con el host, que ya entonces se
documentó como "no tomó efecto"). Pero **`docker-compose.yml` sí usa esas
variables** para un hook de `s6-overlay` que remapea al usuario interno
`hermes`. En la práctica el proceso real del gateway (confirmado con
`ps aux` dentro del contenedor: `hermes gateway run --replace` corre como
usuario `hermes`, uid **10000**, nunca root) — pero **partes de
`/root/.hermes` terminaron con dueño `root:root`** (el directorio raíz
mismo, `cron/`, `memories/`, `skills/` — no todos los archivos, mezcla
rara), dejando al proceso real (uid 10000) sin poder entrar a esas rutas.
No se pudo confirmar el mecanismo exacto que hace el chown a root (el hook
de remap de usuario documentado en `docker-compose.yml` dice remapear el
*usuario*, no debería tocar la propiedad de archivos ya existentes en el
volumen) — pero el patrón encaja: con `HERMES_UID=0`, cualquier proceso
que corra como root dentro del contenedor (p.ej. un `docker compose exec`
sin usuario explícito, que por defecto entra como root) y escriba/reescriba
archivos en `/opt/data` los deja con dueño root, y algo en ese flujo alcanzó
también a los directorios.

**Arreglo aplicado:**

```bash
chown -R 10000:10000 /root/.hermes
sed -i 's/^HERMES_UID=0$/HERMES_UID=10000/; s/^HERMES_GID=0$/HERMES_GID=10000/' /root/hermes-agent/.env
cd /root/hermes-agent && docker compose restart gateway
```

Verificado: tras el restart, `/root/.hermes` y sus subdirectorios siguieron
en `10000:10000` (antes del fix, cada restart parece haber podido revertirlo
a `root:root` — ya no debería, porque ahora `HERMES_UID`/`HERMES_GID` del
`.env` coinciden con el uid real del proceso). `docker compose logs
gateway` sin errores de permisos en el minuto siguiente al restart.

**Sospecha sin confirmar:** esto probablemente explica también por qué
desapareció la config de STT (y posiblemente por qué el config.yaml pasó de
75 KB el 12 de julio a ~6 KB ahora, sin comentarios) — si en algún momento
el proceso real (uid 10000) intentó escribir `config.yaml` dentro de un
directorio que en ese momento era `root:root`, pudo fallar silenciosamente o
forzar algún camino de regeneración desde template. Si el problema de STT (u
otro) vuelve a aparecer, revisar primero `ls -la /root/.hermes` antes de
asumir que es un problema de config.

## Modelo/proveedor LLM: migración de opencode-go a la API directa de DeepSeek (2026-09-03)

Pedido del usuario: dejar de pasar por el gateway de OpenCode (`opencode-go`) y
hablar directo con la API de DeepSeek para el chat principal. Hermes ya trae un
proveedor nativo `deepseek` (lee `DEEPSEEK_API_KEY`, apunta por defecto a
`api.deepseek.com` — ver `hermes_cli/config.py` y `hermes_cli/doctor.py` en el
repo), así que no hizo falta ningún parche, solo config.

### Cambios aplicados

- **`/root/.hermes/.env`** (no el `.env` del repo — ver § "Dos archivos .env"):
  se agregó `DEEPSEEK_API_KEY=...`. `OPENCODE_GO_API_KEY` se dejó intacta en el
  archivo (sin usar por ahora) por si hace falta revertir.
- **`/root/.hermes/config.yaml`**:
  - `model.provider`: `opencode-go` → `deepseek` (modelo default sigue siendo
    `deepseek-v4-flash`, ahora servido directo por DeepSeek).
  - `model_aliases.rapido.provider`: mismo cambio, mismo modelo.
  - `model_aliases.potente`: antes `kimi-k2.7-code` vía `opencode-go` — se
    migró a `deepseek-v4-pro` vía `deepseek`, porque la API de DeepSeek no
    sirve modelos Kimi/Moonshot. Si más adelante se quiere volver a tener un
    modelo Kimi disponible como "potente", hay que devolver ese alias a
    `opencode-go` (la key sigue en `.env`) en vez de forzarlo por DeepSeek.
- `chown 10000:10000` + `chmod 600` en ambos archivos editados (el proceso del
  gateway corre como uid 10000, no root — ver § "Nota sobre HERMES_UID/HERMES_GID").
- `docker compose restart gateway`.

### Verificado end-to-end (2026-09-03)

```bash
docker compose exec gateway hermes status   # → Provider: DeepSeek, DeepSeek ✓ sk-4...37d3
docker compose exec gateway hermes -z '¿Qué modelo y proveedor estás usando ahora mismo?' --safe-mode
docker compose exec gateway hermes -z 'test' --model potente --safe-mode
```

Ambas pruebas respondieron correctamente citando DeepSeek como proveedor, sin
errores en `docker compose logs gateway`.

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

## API server: cliente externo (app de escritorio) — 2026-07-28

Se habilitó el **`api_server`**, una plataforma de primera clase de Hermes
(`gateway/platforms/api_server.py`, ~5000 líneas) que expone sesiones, chat con
streaming SSE, jobs y cron por HTTP. Es lo que consume la
[app de escritorio](../../../desktop/hermes-desktop/README.md).

### Configuración

En `/root/.hermes/.env` (NO en `/root/hermes-agent/.env` — ver § "Dos archivos
`.env`"):

```bash
API_SERVER_ENABLED=true
API_SERVER_HOST=127.0.0.1     # loopback: NO expuesto a internet
API_SERVER_PORT=9120
API_SERVER_KEY=<40 chars aleatorios>
```

Backup del `.env` previo en `/root/.hermes/.env.bak-apiserver`. Auth es
`Authorization: Bearer $API_SERVER_KEY`; sin cabecera devuelve `401`
(verificado).

Se llega desde fuera **solo por túnel SSH** — la app abre
`ssh -N -L 19120:127.0.0.1:9120`. No se tocó NPM ni se publicó ningún
subdominio, así que la superficie de ataque nueva es cero.

### Endpoints que usa la app

| Método | Ruta |
|---|---|
| `GET` | `/health` |
| `POST` | `/api/sessions` |
| `POST` | `/api/sessions/{id}/chat/stream` |

El stream es SSE con estos eventos, en orden: `run.started`, `message.started`,
`assistant.delta` (uno por trozo de texto), `tool.progress`,
`assistant.completed` (texto final completo), `run.completed`, `done`.

Ojo con `tool.progress`: el `tool_name` `_thinking` **no** es una herramienta
real, es el razonamiento del modelo. La app lo filtra para no mostrar
"Consultando _thinking…".

### ⚠️ El toolset del `api_server` NO es igual al de Telegram

`config.yaml` → `platform_toolsets` no tiene entrada para `api_server`, así que
cae al default. Comparado con `telegram`, **le faltan cuatro**:

```
telegram   (18): … clarify, computer_use, kanban, tts …
api_server (14): sin clarify, sin computer_use, sin kanban, sin tts
```

`gbrain` **sí** está en ambos, así que las tareas funcionan igual por la app
(verificado: lista los 3 `type=task` correctamente). Que falte `tts` no importa
para la app, porque la voz la resuelve el
[voice-proxy](../hermes-voice-proxy/README.md), no la herramienta interna.

Si algún día se quiere paridad total con Telegram, hay que añadir a
`config.yaml`:

```yaml
platform_toolsets:
  api_server:
    - hermes-telegram   # o la lista explícita que se quiera
```

### ⚠️ El API server no maneja audio

```json
GET /v1/capabilities → { "audio_api": false, "realtime_voice": false }
```

No acepta notas de voz ni ofrece voz en tiempo real. Por eso la app de
escritorio hace STT/TTS contra el voice-proxy y a Hermes solo le manda texto.
No confundir con Telegram, donde el gateway sí hace auto-TTS/STT por su cuenta.

### Gotcha de la primera prueba

La primera pregunta por el API (*"¿cuáles son mis tareas para hoy?"*) devolvió
"su lista de tareas está vacía", cuando por CLI sí encontraba la tarea de IOA.
**No era un problema de cableado**: preguntando explícitamente por gbrain las
listó las tres sin problema. Es que en una sesión recién creada, sin el
contexto acumulado que sí tiene el chat de Telegram, el agente no siempre va a
buscar a gbrain por iniciativa propia. Si vuelve a pasar, conviene darle un
`system_prompt` a la sesión al crearla (`POST /api/sessions` lo acepta).

# Hermes Desktop

App de escritorio (Windows) para hablar con el Hermes del VPS **sin pasar por
Telegram**: chat por texto con streaming, push-to-talk por voz, y las mismas
herramientas que en Telegram (tareas de gbrain, crons, terminal, web…).

A diferencia del resto de este repo, esto **no corre en el VPS**: corre en la
máquina del señor y se conecta al servidor por un túnel SSH.

## Arquitectura

```
App Electron (Windows)
   │
   │  túnel SSH  (ssh -N -L 19120:127.0.0.1:9120 -L 19121:127.0.0.1:9121)
   ▼
VPS ──┬── 127.0.0.1:9120  Hermes API server   (gateway/platforms/api_server.py)
      └── 127.0.0.1:9121  hermes-voice-proxy  (TTS/STT, ver docker/apps/hermes-voice-proxy/)
```

Nada de esto está expuesto a internet: ambos servicios ligan `127.0.0.1` en el
VPS y solo se alcanzan a través del túnel. La superficie de ataque nueva es
cero — quien no tenga la llave SSH no llega.

### Reparto de responsabilidades

| Proceso | Qué hace | Qué NO hace |
|---|---|---|
| `src/main.js` | túnel SSH, guarda la API key, llamadas HTTP | no pinta nada |
| `src/hermes-client.js` | cliente HTTP + parser SSE (sin dependencias de Electron, por eso es testeable) | no sabe de Electron ni de IPC |
| `src/preload.js` | puente IPC explícito | **nunca** expone la API key |
| `src/renderer/` | interfaz y captura de micrófono | no ve la API key ni habla con la red |

La API key vive solo en el proceso principal y en
`%APPDATA%/hermes-desktop/config.json` (modo 600). El renderer nunca la recibe.

## Instalación

```powershell
cd desktop\hermes-desktop
npm install
npm start
```

Requisitos: Node 18+ y el cliente `ssh` de Windows (viene con Windows 10/11), con
el alias `hetzner-vps` ya configurado en `~/.ssh/config` — el mismo que usas en
la terminal.

### Primera ejecución

1. Comprueba el alias SSH (por defecto `hetzner-vps`).
2. Pulsa **Obtener del VPS** — lee la `API_SERVER_KEY` por SSH y la guarda. No
   hay que copiar nada a mano, y de paso confirma que el acceso SSH funciona.
3. Pulsa **Conectar**. Abre el túnel y crea una sesión.

## Uso

- **Texto:** escribe y `Enter` (`Shift+Enter` para salto de línea).
- **Voz:** mantén pulsado **Hablar**, o mantén la **barra espaciadora** con el
  foco fuera del cuadro de texto. Al soltar, se transcribe y se envía.
- **Responder con voz:** interruptor arriba a la derecha. Encendido, cada
  respuesta se sintetiza y se reproduce.
- **Nueva:** rota la sesión (equivalente a `/new` en Telegram).

Las tareas se piden por chat, igual que en Telegram: *"¿qué tengo hoy?"*,
*"agrega tarea: llamar al contador"*. El agente usa el MCP de gbrain.

## ⚠️ Gotcha: `ELECTRON_RUN_AS_NODE` en terminales de VSCode

Los terminales integrados de VSCode (y de cualquier editor que sea a su vez
Electron) exportan `ELECTRON_RUN_AS_NODE=1` a los procesos hijos. Con esa
variable puesta, el binario de Electron **arranca como Node puro**:
`process.type` queda `undefined`, `require('electron')` devuelve la *ruta* del
ejecutable en vez de la API, y la app revienta en la primera línea con un
`TypeError: Cannot read properties of undefined (reading 'getPath')` bastante
desconcertante.

Por eso `npm start` no llama a `electron` directamente sino a
[`scripts/start.js`](scripts/start.js), que limpia la variable antes de lanzar.
Si algún día se cambia el script de arranque, hay que conservar ese detalle.

## ⚠️ Gotcha: `Address already in use` en los puertos del túnel

Si al conectar aparece:

```
bind [127.0.0.1]:19120: Address already in use
Could not request local forwarding.
```

es que algo ya está escuchando en `19120`/`19121`. Como el túnel usa
`ExitOnForwardFailure=yes` (a propósito: mejor morir que dejar creer que hay
túnel cuando no lo hay), ssh se cae en el acto.

La app **ya se defiende sola** de los casos benignos: antes de lanzar `ssh`
sondea los puertos locales con `/health` de ambos servicios, y si responden
correctamente **reutiliza el túnel existente** en vez de intentar abrir otro.
Eso cubre otra instancia de la app abierta, un `ssh -L` lanzado a mano para
`npm run smoke`, o un huérfano de un cierre anormal que siga funcionando. Un
túnel reutilizado **no** se mata al cerrar la app, porque no es suyo.

Si el puerto está ocupado por algo que *no* es un túnel válido, la app muestra
el PID culpable y cómo matarlo:

```powershell
Get-NetTCPConnection -LocalPort 19120 -State Listen | Select-Object OwningProcess
Stop-Process -Id <PID>
```

### El corolario venenoso: `ExitOnForwardFailure=yes` NO garantiza que ssh muera

Este fue el bug que dejaba la app colgada en "Abriendo tunel..." sin un solo
mensaje. Si ssh consigue bindear **alguno** de los forwards —la variante IPv6
(`[::1]`), o el segundo puerto— se queda **vivo** aunque haya fallado el que
importa. Comprobado ocupando 19120 con un socket que acepta pero nunca
responde:

```
[tunnel] ssh stderr: bind [127.0.0.1]:19120: Address already in use
   ...y ssh sigue corriendo, con 19121 y las IPv6 bindeadas
```

La app entonces sondeaba `/health` contra un puerto muerto. Como el TCP
*connect* sí tiene éxito (hay alguien escuchando), cada intento agotaba el
timeout completo en vez de fallar rápido: **62 s** de silencio con timeout de
2 s, y más de **2 minutos** con el de 5 s que había originalmente. Desde fuera
es indistinguible de un cuelgue.

Tres defensas, todas necesarias:

1. `tunnel.js` vigila el stderr de ssh y, en cuanto ve un fallo irrecuperable
   (`address already in use`, `permission denied`, `could not resolve
   hostname`…), **abandona el sondeo de inmediato** — ssh ya dijo que no puede.
2. Los sondeos usan timeout de 2 s, no 5 s.
3. El renderer tiene un vigilante de 45 s: si el proceso principal no dice
   *nada*, desbloquea el botón y te manda a mirar los logs.

Resultado medido: **4,5 s con un error accionable**, frente a 62,5 s de
silencio.

## ⚠️ Gotcha: los títulos de sesión de Hermes son únicos para siempre

`POST /api/sessions` rechaza con `400 invalid_title` cualquier título que ya
exista en `state.db` — y borra la sesión recién creada al hacerlo:

```json
{"error": {"message": "Title 'Escritorio' is already in use by session api_...",
           "code": "invalid_title"}}
```

Como los títulos persisten indefinidamente, un título fijo funciona **una sola
vez en la vida del VPS**. La primera versión de la app mandaba siempre
`"Escritorio"`, así que reventaba en el segundo arranque.

`createSession()` le añade marca de tiempo al segundo y, si dos sesiones caen
en el mismo segundo, reintenta con un sufijo aleatorio; como último recurso
crea la sesión sin título. Si se toca esa función, hay que conservar ese
comportamiento.

## ⚠️ Gotcha: `element.hidden` NO oculta si el CSS fija `display`

Este fue el bug de verdad detrás de "se queda abriendo túnel infinitamente", y
costó tres intentos encontrarlo porque **el túnel siempre funcionó**.

El atributo `hidden` oculta a través de la hoja del *user-agent*
(`[hidden] { display: none }`), que tiene **menos prioridad que cualquier regla
de autor** que fije `display`. Como `.setup` y `.app` son `display: grid`,
`els.setup.hidden = true` se ejecutaba sin error y **no ocultaba nada**: la
pantalla de conexión seguía visible con el botón congelado en "Abriendo
tunel...", mientras por detrás la conexión estaba perfectamente establecida.

La cura es una línea en `styles.css`, que **no se debe quitar**:

```css
[hidden] { display: none !important; }
```

El log que lo demostró (el túnel arriba y el renderer recibiendo el evento, sin
que la interfaz cambiara):

```
[14:08:23.206] [tunnel] estado -> up
[14:08:23.207] [renderer:info] (app.js:118) onTunnelState recibido: state=up
```

### Punto ciego de las pruebas que lo permitió

`npm run smoke` ejercita `hermes-client.js` con **Node puro** — nunca abre
Electron. Eso lo hace rápido y fiable para la parte de red, pero significa que
**el IPC main→renderer y toda la interfaz quedan sin probar**. Los tres únicos
mensajes que van en esa dirección (`tunnel:state`, `chat:delta`, `chat:tool`)
son invisibles para el smoke test. Un fallo ahí no lo detecta nadie.

Herramientas añadidas para no volver a quedarse a ciegas:

| Flag / mecanismo | Para qué |
|---|---|
| `npm start -- --auto-connect` | dispara "Conectar" solo, sin pulsar nada — permite reproducir el arranque completo desde un script |
| `npm start -- --dev` | abre DevTools |
| `console-message` | reenvía **la consola del renderer** al terminal de `npm start` |
| `preload-error`, `render-process-gone` | avisan si el preload o el renderer se caen |

Sin el reenvío de la consola del renderer, este bug era indiagnosticable desde
fuera: el proceso principal decía `estado -> up` y todo parecía correcto.

## ⚠️ Límite conocido: la voz es por turnos, no full-duplex

El API server de Hermes declara explícitamente en `/v1/capabilities`:

```json
{ "audio_api": false, "realtime_voice": false }
```

O sea: Hermes **no** acepta audio por su API ni ofrece voz en tiempo real tipo
"Realtime API". No se puede interrumpir al agente mientras habla. El ciclo es
por turnos —hablar → transcribir → responder → sintetizar— igual que una nota
de voz de Telegram, con ~4-7 s de ida y vuelta.

Por eso la app hace STT y TTS **por su cuenta** contra el voice-proxy, y a
Hermes solo le manda texto.

## Voz: Kokoro local en la app, Grok en Telegram (2026-07-29)

La app **no** usa el mismo TTS que Telegram. Usa **Kokoro-82M en la GPU de esta
máquina** (el sidecar de `C:\soniox-translation-demo\desktop-app-local-ai`),
con respaldo automático al Grok del VPS si el sidecar no está corriendo.

### Por qué

| | Grok (VPS) | Kokoro (local) |
|---|---|---|
| Coste | por carácter | **cero** |
| Latencia (medida) | 2.8 s | **0.38-0.59 s** |
| Rendimiento | — | 17.5 s de audio en 0.40 s → **44× tiempo real** |
| Condensación previa | sí, obligada por el coste | **no hace falta** |

Lo importante es la última fila. El TTS de la nube obligaba a un pre-pass que
resumía la respuesta a 1-3 frases para no disparar la factura (ver
`docker/apps/hermes-agent/README.md` § condensar). Con Kokoro local eso sobra:
**la app lee la respuesta completa**, que era justamente el objetivo.

Telegram sigue con Grok porque el VPS no tiene GPU.

### Requisito

El sidecar tiene que estar corriendo:

```powershell
cd C:\soniox-translation-demo\desktop-app-local-ai\local-ai-server
python server.py
```

Si no responde, la app **se cae sola a Grok** y avisa en el chat. No se queda
sin voz.

### Precalentado

La primera síntesis arranca el worker de Kokoro y carga el modelo en la GPU:
**~30 s**. Por eso `startSession()` dispara `warmUpTts()` en segundo plano nada
más conectar, y cuando el señor habla por primera vez el modelo ya está
caliente.

## ⚠️ El texto que se sintetiza NO es el que se ve en el chat

Son dos caminos distintos a propósito:

- **Chat**: markdown, tablas, cifras y símbolos intactos.
- **TTS**: pasa por `src/tts-text.js` → prosa plana, solo comas y puntos, y
  **todas las cifras escritas en palabras**.

Kokoro lee fatal los números (`7.000` sale como "siete punto cero cero cero") y
deletrea la puntuación de markdown. Ejemplo real de la conversión:

```
ENTRADA (lo que se ve en el chat):
  ## Resumen de hoy
  Señor, tiene **3 tareas** pendientes:
  | Prioridad | Tarea |
  |---|---|
  | Alta | Crear el header de IOA |
  El presupuesto es de $7.000.000, un 12.5% más que el mes pasado.
  La reunión es a las 14:30 ✅ — ver [detalles](https://ejemplo.com).

SALIDA (lo que recibe el TTS):
  Resumen de hoy. Señor, tiene tres tareas pendientes, Prioridad, Alta,
  Tarea, Crear el header de IOA. El presupuesto es de siete millones de
  pesos, un doce punto cinco por ciento más que el mes pasado. La reunión
  es a las catorce treinta, ver detalles.
```

Cubre: markdown completo, **tablas convertidas a frases** (emparejando cada
celda con su encabezado), emojis, enlaces, símbolos (`%`, `$`, `€`, `°`, `&`),
ordinales, **horas** (`14:30` → "catorce treinta"), **fechas** (`28/07/2026` →
"veintiocho de julio de dos mil veintiséis"), y cardinales hasta billones con
apócope correcto (`21.000` → "veintiún mil", no "veintiuno mil").

### Por qué es determinístico y no una llamada a un LLM

Se evaluó usar un modelo para esto. Se descartó por tres razones:

1. **Latencia**: Kokoro sintetiza en 0.4 s. Una llamada de red de 1-2 s para
   "limpiar el texto" multiplicaría por cuatro el tiempo de respuesta.
2. **Coste**: reintroduciría el coste por token que quitar era el objetivo.
3. **Fiabilidad**: con números un LLM es *menos* fiable que una tabla de
   conversión — puede redondear, omitir o inventar. Aquí es exacto y se prueba.

`npm run test:tts` — 65 pruebas, sin dependencias.

### ⚠️ Trampa al verificar: Whisper renormaliza los números

Al validar esto end-to-end (`npm run test:kokoro`: normaliza → Kokoro → WAV →
Whisper), **no se puede usar la transcripción para comprobar que Kokoro dijo
palabras y no cifras**. Whisper normaliza al transcribir: oye "siete millones"
y escribe "7 millones"; oye "doce punto cinco por ciento" y escribe "12.5%".

La primera versión de esa prueba fallaba por eso, y el fallo era de la prueba,
no del código. Lo que sí se puede afirmar:

- que el **valor** sobrevivió el viaje completo (si Kokoro hubiera leído mal
  `7.000.000`, Whisper no podría reconstruir "7 millones");
- que el texto que entró al TTS no tenía ni un dígito — eso se comprueba
  directamente sobre la salida del normalizador, no sobre el audio.

### Limitación conocida: palabras en inglés

Kokoro usa el G2P español, así que los anglicismos salen mal. En la prueba real
"header" se pronunció de forma que Whisper transcribió como *"EADER"*. Afecta a
la jerga técnica (header, footer, deploy, build). No hay arreglo limpio sin un
glosario de pronunciación; de momento se acepta.

## Por qué el STT sigue siendo el mismo que Telegram

El **STT no cambió**: sigue siendo `openai/whisper-1` vía OpenRouter, a través
del voice-proxy, que ejecuta el mismo `/root/.hermes/scripts/openrouter_stt.py`
que usa el gateway para Telegram (montado read-only). Se evaluó pasarlo también
a local y **se descartó**: el `server.py` del sidecar recarga
`whisperx large-v3` en la GPU en cada petición y lo libera al terminar (por la
restricción de 8 GB de VRAM), así que cada transcripción pagaría la carga
completa del modelo — probablemente más lento que los 1.8 s que ya da la nube.

El **TTS del VPS** (`grok_tts.py`, voz `leo`, con condensación) sigue ahí como
respaldo cuando el sidecar local no está corriendo.

## Prueba end-to-end sin abrir la interfaz

`src/hermes-client.js` no depende de Electron justamente para esto:

```powershell
# en otra ventana, deja el túnel abierto:
ssh -N -L 19120:127.0.0.1:9120 -L 19121:127.0.0.1:9121 hetzner-vps

# y luego:
npm run smoke -- (ssh hetzner-vps "grep '^API_SERVER_KEY=' /root/.hermes/.env | cut -d= -f2")
```

Comprueba salud de ambos servicios, creación de sesión, streaming, acceso a
gbrain y el round-trip TTS→STT.

### Verificado end-to-end (2026-07-28)

```
OK    Hermes /health  -> v0.18.2
OK    voice-proxy /health  -> tts=grok_tts.py voz=leo
OK    la voz es la misma que Telegram
OK    crear sesion  -> api_1785244743_8b365449
OK    chat con streaming  -> 3 deltas, "Listo."
OK    gbrain accesible desde la app  -> Crear header y footer de IOA | Preparar presentación… | Comprar jabón…
OK    TTS devuelve audio  -> 63744 bytes
OK    el audio es MP3 valido  -> primeros bytes: fff3c4
OK    STT transcribe el audio  -> "Buenas tardes, señor. La aplicación de escritorio ya funciona."
```

## Pendiente / ideas

- Empaquetado con `electron-builder` para tener un `.exe` con icono en vez de
  `npm start`.
- Reconexión automática del túnel cuando cae la red (hoy avisa y hay que
  pulsar Conectar de nuevo).
- Modo manos libres (VAD) como alternativa al push-to-talk.
- Historial: al abrir, la app arranca sesión nueva; no reengancha la anterior.

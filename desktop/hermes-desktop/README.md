# Hermes Desktop

App de escritorio (Windows) para hablar con el Hermes del VPS **sin pasar por
Telegram**: chat por texto con streaming, push-to-talk por voz, una burbuja
flotante que escucha con un clic, y las mismas herramientas que en Telegram
(tareas de gbrain, crons, terminal, web…).

A diferencia del resto de este repo, esto **no corre en el VPS**: corre en la
máquina del señor y se conecta al servidor por un túnel SSH.

## Arquitectura

```
┌─ App Electron (Windows) ───────────────────────────────┐
│  Ventana principal (chat)      Burbuja flotante        │
│  se oculta al cerrarla    ←──→  siempre encima de todo  │
│         │                            │                 │
│         └──────── 1 sesion compartida ─────────────────┤
└──────────────────────┬──────────────────────────────────┘
                        │  túnel SSH (19120→9120, 19121→9121)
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
| `src/main.js` | túnel SSH, sidecar de Kokoro, la ventana principal Y la burbuja, la sesión compartida, guarda la API key, llamadas HTTP | no pinta nada |
| `src/hermes-client.js` | cliente HTTP + parser SSE (sin dependencias de Electron, por eso es testeable) | no sabe de Electron ni de IPC |
| `src/wake-phrases.js` | reconocía "Hey Hermes"/"Gracias Hermes" — **ya no está conectado**, ver § "Por qué el clic sustituyó a Hey Hermes" | nada, hoy no se llama |
| `src/speech-chunker.js` | trocea la respuesta por frases mientras llega, respetando tablas y bloques de código (puro, testeable) | no sintetiza ni reproduce |
| `src/chimes.js` | graba y cachea los acuses pregrabados de la burbuja | no decide cuándo suenan |
| `src/preload.js` | puente IPC explícito, compartido por las dos ventanas | **nunca** expone la API key |
| `src/renderer/pcm.js` | buffer circular (pre-roll), remuestreo y codificador WAV — doble uso: `<script>` y `require()` | no toca el micrófono |
| `src/renderer/capture-worklet.js` | `AudioWorklet` que pasa el micrófono en crudo al hilo principal | nada más: solo agrupa bloques |
| `src/renderer/speech-player.js` | encola y reproduce los fragmentos de voz en orden (compartido por las dos ventanas) | no sintetiza |
| `src/renderer/app.js` | ventana principal: chat, push-to-talk | no sabe de la burbuja |
| `src/renderer/bubble.js` | burbuja: el interruptor de escucha (clic), captura+VAD, manda los comandos | no pinta el historial (eso lo hace la ventana principal, vía sesión compartida) |

La API key vive solo en el proceso principal y en
`%APPDATA%/hermes-desktop/config.json` (modo 600). El renderer nunca la recibe.

### Una sola sesión, dos ventanas

`main.js` mantiene `sharedSessionId` — la MISMA sesión de Hermes para el chat
escrito y para la burbuja de manos libres. Así, hablarle y escribirle son una
sola conversación continua, no dos hilos separados. Cuando la burbuja manda un
comando, la ventana principal lo refleja en su historial (vía
`chat:incoming-user-message`) aunque esté oculta en ese momento — al reabrirla
el señor ve el intercambio completo.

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

## La burbuja flotante: un clic para hablar

Al abrir la app aparece un círculo flotante (por ahora, solo eso — más
adelante podría llevar una mascota o imagen propia) que se queda **siempre
encima de todas las ventanas**, incluso si cierras la ventana de chat.

**El clic es el interruptor:**

| Color | Estado | Qué hace |
|---|---|---|
| **negro con aro blanco** | en reposo | **sorda**: no graba, no transcribe, no gasta nada |
| **verde** | escuchando | captura lo que diga y lo manda como orden |
| latón, pulsando | hablando | Hermes está respondiendo |
| rojo punteado | sin túnel | no se deja activar (sin túnel no hay transcripción) |

- **Clic** → se pone verde y contesta **"Sí, señor."**
- **Clic otra vez** → vuelve a negro y contesta **"Es un placer, señor."**
- **Clic derecho**: menú con "Mostrar Hermes", "Nueva conversación" y "Salir".
  Desde que el clic izquierdo es el interruptor, este menú es la **única** vía
  para volver a la ventana principal — y "Salir" la única forma de cerrar la
  app de verdad (cerrar la ventana con la X solo la oculta, ver más abajo).
- Se puede **arrastrar** a cualquier parte de la pantalla; la posición se
  recuerda entre arranques.
- Si se activa y no se dice nada en 45 s, **se apaga sola** y se vuelve negra
  (ver § el timeout, más abajo).

### ⚠️ Por qué el clic sustituyó a "Hey Hermes"

No es solo comodidad: el clic **elimina de raíz** el peor defecto del diseño
anterior.

Para poder oír "Hey Hermes" había que transcribir **cada ruido** que el VAD
confundiera con habla, aunque no fuera para Hermes. Eso significaba costo real
de API en reposo y —más serio— mandar a la nube audio del cuarto que nadie
había pedido enviar. En una prueba real, un vídeo de YouTube sonando de fondo
acabó transcrito y enviado al agente **como una orden, dos veces seguidas**.

Con el clic, la app está **completamente sorda hasta que el señor decide lo
contrario**: cero transcripciones no solicitadas, cero gasto en reposo, y el
estado siempre visible en el color. `onBlock()` descarta los bloques de audio en
la primera línea si el modo no es `listening` — es la garantía estructural, no
una promesa.

El módulo `src/wake-phrases.js` **sigue existiendo y sus 35 pruebas siguen
pasando**, pero ya no está conectado. Volver a enchufarlo (para tener el manos
libres *además* del clic) son pocas líneas: reexponer `matchWake`/`matchSleep`
en `preload.js` y consultarlos en `handleUtterance`.

### Arquitectura de la escucha

```
CLIC en la burbuja  →  verde  →  acuse PREGRABADO desde memoria: 0 ms
   │                                          (chimes.js)
   ▼
Microfono (el grafo de audio esta montado siempre, pero en negro los bloques
se descartan en la primera linea de onBlock: la app esta SORDA)
   │
   ▼
Captura continua a PCM crudo con PRE-ROLL de 0.6 s
(capture-worklet.js + pcm.js) — buffer circular: el arranque de la frase
ya esta grabado cuando el VAD se da cuenta de que era voz.
   │
   ▼
VAD local (bubble.js) — mide volumen, 100% gratis, nunca sale del equipo.
Decide CUANDO alguien empieza/termina de hablar.
   │  (solo cuando detecta una frase completa: rebobina, baja a 16 kHz, WAV)
   ▼
Whisper (el mismo STT de Telegram, via voice-proxy) — transcribe
   │
   ▼
Sesion compartida de Hermes
   │  respuesta en streaming, troceada por frases (speech-chunker.js)
   ▼
Kokoro local, una frase a la vez → speech-player.js las encola → altavoces
   (empieza a hablar tras la PRIMERA frase, no tras la ultima)
```

El grafo de audio se monta una sola vez al arrancar y **no** se desmonta al
apagar la escucha. Montarlo y desmontarlo en cada clic haría que la primera
palabra tras pulsar se perdiera mientras el micrófono arranca — justo lo que el
pre-roll viene a evitar. Descartar bloques cuesta una comparación.

### ⚠️ El pre-roll: por qué se perdía el arranque de la frase

La primera versión empezaba a grabar **después** de que el VAD confirmara que
había voz, es decir ~200-300 ms tarde. Para una frase larga es irrelevante;
para una corta se come casi toda la primera sílaba. Se descubrió con *"Hey
Hermes"* —dos palabras, unos 800 ms—, al que llegaba a Whisper como `"y
Hermes"` o `"ermes"`. **Sigue importando con el clic**: la primera palabra que
diga el señor justo después de pulsar es igual de vulnerable.

Con `MediaRecorder` no se puede arreglar limpio: el contenedor webm solo lleva
cabecera en el primer trozo, así que no se pueden coger trozos del medio y
armar un fichero válido. De ahí el cambio a **PCM crudo** (`AudioWorklet`) con
un buffer circular de 0.6 s y un codificador WAV propio: cuando el VAD dice
"esto es voz", se rebobina y la frase llega entera. Además se baja a 16 kHz
—la tasa nativa de Whisper— que recorta a un tercio lo que sube por el túnel
sin perder nada de reconocimiento.

Honestamente: la prueba `test/voice-pipeline-e2e.js` **no consigue demostrar
que el pre-roll sea decisivo**, porque el audio sintético de Kokoro empieza con
un poco de silencio y sobrevive al recorte de 250 ms. Lo que sí demuestra es
que la versión con pre-roll funciona de punta a punta. La justificación del
pre-roll es el mecanismo, no ese experimento.

### ⚠️ Fallo real: la burbuja se ponía verde y no hacía absolutamente nada

Primera versión del clic, probada en vivo. El log lo contó todo:

```
[bubble] nivel ambiente (pico 20s): 0.5256 (umbral 0.02)   ← hablando, y fuerte
[bubble:error] Uncaught RangeError: offset is out of bounds
```

Ni un `frase capturada`, ni un `oi "..."`. El micrófono funcionaba, el VAD
disparaba, y la frase moría en `finishCapture()`:

```js
const totalMs = (totalSampleCount / ...);
discardCapture();                              // ← pone totalSampleCount = 0
const total = new Float32Array(totalSampleCount); // ← longitud 0
total.set(b, offset);                          // ← RangeError
```

Reservaba el destino con un contador que la línea anterior acababa de poner a
cero. Desde fuera: la burbuja se pone verde, uno habla, y no pasa **nada** — sin
error visible, sin respuesta.

**Arreglo:** la longitud se deriva ahora de los propios datos
(`concatBlocks()` en `pcm.js` suma los bloques), así que el desajuste ya no es
expresable — no hay contador que pueda mentir. Y en `finishCapture()` todo lo
que se necesite se toma **antes** de `discardCapture()`.

#### El punto ciego de las pruebas que lo permitió

`test/voice-pipeline-e2e.js` pasaba limpio mientras la burbuja estaba rota,
porque su ayudante `comoLaBurbuja()` **reimplementaba** la conversión a WAV en
vez de llamar al código de producción. Estaba probando una imitación fiel de la
tubería, no la tubería.

Corregido extrayendo `blocksToWav()` a `pcm.js`: ahora la llaman **tanto
`finishCapture()` como la prueba**. Además la prueba trocea el audio en bloques
de 1024 muestras, como los entrega el `AudioWorklet`, en vez de pasar un array
gigante de una pieza — porque el fallo estaba precisamente en unir bloques.

La lección general: un ayudante de prueba que *imita* un paso en vez de
*llamarlo* convierte la prueba en decorativa justo en ese paso.

### Instrumentación: qué oyó, y a qué volumen

Antes no había forma de saber si el problema era el micrófono, el VAD, Whisper o
el emparejado: una frase que no encajaba se descartaba en **absoluto silencio**.
Ahora la consola de `npm start` escribe:

```
[bubble] listo a 48000 Hz, pre-roll 600 ms, umbral 0.02
[bubble] frase capturada: 1420 ms (760 ms de voz), pico RMS 0.184, 44 KB
[bubble] oi "que tareas tengo hoy"
[bubble] nivel ambiente (pico 20s): 0.0071 (umbral 0.02)
```

El **nivel ambiente** es la única forma de calibrar `VAD_THRESHOLD` para su
micrófono y su cuarto: si el pico en reposo se acerca a 0.02, el umbral está
demasiado bajo y disparará con ruido de fondo; si al hablar normal el "pico
RMS" no pasa de 0.02, está demasiado alto y no le oirá.

### ⚠️ Hallazgo real que motivó el cambio al clic

Probando la versión con "Hey Hermes" de punta a punta, un vídeo de YouTube
sonando de fondo en esta misma máquina quedó transcrito por Whisper como texto
en **coreano** — y como la burbuja seguía en modo activo tras la primera prueba,
se lo mandó a Hermes como si fuera una orden real. **Dos veces seguidas**,
porque el modo activo no tenía ningún límite de tiempo:

```
RESULTADO -> mode=active busy=null
[kokoro-sidecar] Synthesizing: 'Entiendo, señor. Parece que ha cambiado de
tema... no hablo coreano...'
[kokoro-sidecar] Synthesizing: 'Señor, reconozco que es una frase en
coreano, pero no hablo...'
```

Se parcheó con un timeout, pero el parche **no resolvía la causa**: mientras la
escucha estuviera activa, cualquier sonido del cuarto seguía siendo candidato a
orden, y encima en reposo se transcribía todo para oír la frase de despertar.
**El clic sí resuelve la causa**: en negro no se lee ni un bloque de audio.

### El timeout de 45 segundos sigue puesto

`IDLE_TIMEOUT_MS` cubre lo único que el clic no cubre: que el señor active la
escucha y se vaya, o se olvide. Si pasan 45 s sin una frase nueva, la burbuja se
apaga sola **y vuelve a negro** — y esa es la diferencia con antes: ahora el
estado se ve. Se apaga sin acuse a propósito: si no está atento, reproducir
audio no sirve de nada y solo puede volver a disparar el VAD.

Lo que sigue sin resolver: **mientras esté en verde y usándose de verdad** (el
reloj se reinicia con cada intercambio), un TV o música de fondo puede colarse
como orden. La mitigación es de uso: apagar con un clic al terminar. Los
audífonos no ayudan — el problema no es eco, es que el micrófono capta cualquier
sonido del cuarto, venga de donde venga.

### Sobre un motor de wake-word de verdad

Si algún día se quiere recuperar el manos libres sin el costo de transcribir
todo, lo correcto sería un detector de palabra clave 100% local (Porcupine u
openWakeWord). Ninguno trae "Hey Hermes" de fábrica: habría que entrenar uno a
medida o generar la frase en la consola de Picovoice — un paso que solo puede
dar el señor. Con eso, el clic y la voz podrían convivir sin ninguna de las dos
pegas.

### Verificado de punta a punta (2026-07-29)

El camino de audio se verifica con `npm run test:voice`, que no simula nada:
Kokoro sintetiza de verdad, se arma el WAV exactamente como lo hace la burbuja
(pre-roll incluido), se manda al Whisper real por el túnel y se comprueba la
transcripción. Ver § "Verificado end-to-end (2026-07-29)" más abajo.

Lo que **no** se puede verificar desde aquí: **el VAD sobre un micrófono en
vivo**. Los valores de `VAD_THRESHOLD`/`SILENCE_END_MS` en `bubble.js` son un
punto de partida razonable; casi seguro haga falta calibrarlos con su micrófono y
su cuarto reales, y para eso están los logs de `nivel ambiente` y `pico RMS`.

## Cerrar la ventana ya NO cierra la app

Como la burbuja (y la escucha que corre dentro de ella) debe seguir viva aunque
se cierre la ventana de chat, la X de la ventana principal ahora solo la
**oculta** (`mainWindow.hide()`), no la destruye. Para salir de verdad: clic
derecho en la burbuja → **Salir**.

Si la burbuja misma llegara a caerse (crash del renderer), `main.js` la
recrea sola — es el ancla de "siempre flotando"; sin ella no quedaría ninguna
forma de reabrir la app salvo matando el proceso a mano.

## ⚠️ Límite conocido: "siempre encima de todo" tiene un tope

`alwaysOnTop: true` con nivel `'screen-saver'` (el más alto que ofrece
Electron en Windows) mantiene la burbuja por encima de casi cualquier
ventana. La excepción universal: un juego en **pantalla completa exclusiva**
(DirectX) puede seguir tapándolo todo, sin importar el nivel — es una
limitación del driver/SO, no de esta app (le pasa igual a los overlays de
Discord, MSI Afterburner, etc. — solo se sortea con hooks específicos por
juego, fuera de alcance aquí).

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
**~30 s**. Por eso el proceso principal dispara `warmUpTts()` en cuanto el
sidecar responde (`kokoro:state === 'up'`), y de paso graba los acuses de la
burbuja.

Antes lo disparaba el renderer al conectar el túnel, lo cual ataba algo 100%
local (la GPU de esta máquina) a algo que no tiene nada que ver (el SSH al VPS):
si no se pulsaba "Conectar", la burbuja se quedaba sin acuses y Kokoro frío.

### ¿Y Kokoro servido por OpenRouter? Medido: 30-60× más lento

`hexgrad/kokoro-82m` **sí existe** en OpenRouter (lo sirven DeepInfra y
Together, `text->speech`, $0.62/M caracteres). No aparece en
`/api/v1/models` porque ese catálogo solo lista modelos `text->text`; hay que
consultar `/api/v1/models/hexgrad/kokoro-82m/endpoints`. Se llama con
`POST /api/v1/audio/speech` (estilo OpenAI) y devuelve un WAV de 24 kHz.

Es el **mismo modelo**, así que la única diferencia es dónde corre. Medido con
la misma frase, y midiendo desde el VPS (5 ms de latencia de conexión, o sea el
mejor caso posible — desde esta máquina en Colombia sería peor):

| frase | Kokoro local (esta GPU) | Kokoro vía OpenRouter |
|---|---|---|
| `"Sí, señor."` (10 chars) | **0.07-0.13 s** | 2.45-4.13 s |
| 87 caracteres | **0.12-0.23 s** | 4.44-8.53 s |
| primera llamada (frío) | ~30 s, una vez | 21.2 s |

Lo que se paga en OpenRouter no es el modelo: es la red y la cola del
proveedor. Conclusión: **no se cambia**. El local es gratis y entre 30 y 60
veces más rápido.

## Empezar a hablar tras la PRIMERA frase, no tras la última

El camino original era estrictamente secuencial, y ahí estaba casi toda la
espera:

```
[el agente piensa y escribe TODO] → [Kokoro sintetiza TODO] → primera palabra
```

o sea que la espera era la **suma** de las dos. Ahora
`chat:send-spoken` (main.js) trocea la respuesta por frases con
`src/speech-chunker.js` en cuanto van llegando los deltas del SSE, sintetiza
cada una y la manda al renderer, que las encola y reproduce en orden
(`speech-player.js`):

```
[1a frase] → [TTS] → primera palabra
                     y el resto se sintetiza MIENTRAS suena
```

### Medido de verdad, contra el VPS real

```
pregunta corta (respuesta de 709 chars, 5 fragmentos):
  primer delta del agente ......  3.01 s
  VIEJO: primera palabra .......  7.04 s
  NUEVO: primera palabra .......  3.40 s   ("Por supuesto, señor.")
                                  → 2.1× más rápido

"¿Qué tareas tengo pendientes hoy?" (978 chars, 10 fragmentos, usa herramientas):
  primer delta del agente ......  3.10 s
  respuesta completa ...........  30.55 s   ← el agente consulta tareas
  VIEJO: primera palabra ....... 31.68 s
  NUEVO: primera palabra .......  3.49 s
                                  → 9.1× más rápido, 28 s menos de silencio
```

La segunda fila es la que importa: **cuanto más trabaja el agente, más gana
este cambio**. Una consulta con herramientas tardaba medio minuto en decir la
primera palabra; ahora empieza a los 3.5 s y va hablando mientras trabaja.

### Lo que ya NO se puede mejorar desde aquí

Fíjese en que los 3.4 s que quedan son casi exactamente los **3.0 s del primer
delta del agente**: el TTS ya solo aporta ~0.4 s. Ese suelo es el tiempo que
tarda el modelo del VPS en empezar a responder, y no lo arregla ningún cambio
de TTS — solo un modelo más rápido en `config.yaml` de Hermes. Cualquier
optimización adicional de voz rinde, como mucho, esas 4 décimas.

### Las dos reglas que hacen esto no trivial

No es un `split('.')`:

1. **Nunca se parte una tabla ni un bloque de código.** `tts-text.js` convierte
   tablas enteras a prosa leyendo la cabecera junto con las filas; si le llega
   media tabla, la mitad se lee como basura de pipes. Una prueba pilló que el
   guardián inicial solo miraba si el *buffer* acababa dentro de una valla
   ```` ``` ````, no si el *corte* caía dentro — y partía el bloque justo
   después de ```` ```bash ````.
2. **Un punto al final del buffer no es fin de frase.** Puede ser el `7.` de un
   `7.5` cuyo `5` aún no ha llegado por el SSE. Solo cuenta si detrás hay un
   espacio de verdad.

Otra que salió de las pruebas: el corte mínimo del primer fragmento estaba en
24 caracteres, y `"Buenas tardes, señor."` son 21 — el saludo no cortaba y la
respuesta entera salía de una pieza, justo en el caso más común. Ahora son 12.

## Acuses pregrabados: "Sí, señor." en 0 ms

`src/chimes.js` graba las dos frases de la burbuja **una vez** con Kokoro y las
cachea en `%APPDATA%/hermes-desktop/chimes/`. A partir de ahí suenan desde
memoria del proceso principal: sin red, sin GPU, sin síntesis.

Sintetizarlas al vuelo ya es rápido (0.07 s medidos), pero el **primer**
`/synthesize` de la sesión carga el modelo en la GPU y tarda ~30 s. Un acuse que
llega 30 s tarde no es un acuse. Y así funcionan aunque el sidecar esté caído o
arrancando — justo el rato en que más falta hace saber si la app le oyó.

El nombre del fichero lleva un hash de (frase + voz), así que **editar
`PHRASES` regenera el audio solo** y limpia el viejo; sin eso, cambiar el texto
no tendría efecto y sería un fallo silencioso muy difícil de ver. Hay una
prueba para exactamente eso.

### ⚠️ El acuse instantáneo no lo era durante los primeros 18 segundos

Primera versión: los acuses solo se cargaban en memoria **después** de
`kokoro.warmUp()`, que tarda ~18 s en subir el modelo a la GPU. O sea que
durante los primeros 18 s de vida de la app —justo cuando es más probable que
el señor pulse la burbuja— no había nada en memoria, se caía a sintetizar al
vuelo, y esa síntesis se quedaba esperando esos mismos 18 s. El acuse
instantáneo no ocurría nunca en el único momento en que hacía falta.

Arreglado separando `loadCachedChimes()` (lectura de disco, síncrona, sin
Kokoro) de `ensureChimes()` (genera lo que falte, tras el precalentado). La
primera se llama en `app.whenReady()`. Verificado en el log real:

```
[05:04:35.178] [chimes] cargados de cache: wake, sleep
[05:04:35.294] [kokoro-sidecar] estado -> starting     ← el sidecar aún no existía
[05:04:38.417] [kokoro-sidecar] estado -> up
```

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

### Todas las pruebas

```powershell
npm test              # unitarias, sin red: tts-text, wake-phrases, chunker, pcm
npm run test:voice -- <API_KEY>   # camino de voz completo, infra REAL
npm run smoke -- <API_KEY>        # VPS: sesion, chat, gbrain, TTS/STT
npm run test:kokoro               # sidecar local de Kokoro
npm run test:wake-audio           # Kokoro habla -> Whisper transcribe -> matchWake
```

`npm run test:voice` es la que cubre lo nuevo, y **no simula nada**: sintetiza
con la GPU de verdad, arma el WAV como lo hace la burbuja (pre-roll incluido),
lo manda al Whisper real por el túnel y comprueba que `matchWake` lo reconoce.

### Verificado end-to-end (2026-07-29) — camino de voz nuevo

```
OK     sidecar de Kokoro responde
OK     voice-proxy responde por el tunel  -> stt=openrouter_stt.py
OK     Kokoro sintetiza la frase de despertar  -> 24000 Hz, 1.02 s, 0.38 s
OK     el WAV va a 16 kHz mono (~31 KB por segundo)  -> 31.3 KB/s
OK     el pre-roll añade audio por delante  -> 1.02 s de voz -> 1.63 s enviados
OK     Whisper acepta y transcribe el WAV  -> "¡Ay Hermes!"
OK     matchWake reconoce lo transcrito
OK     despierta con la orden pegada  -> "Hay Hermes agenda una reunión para mañana a las 3 de la tarde."
OK     la orden se separa  -> remainder="agenda una reunion para manana a las 3 de la tarde"
OK     graba los dos acuses  -> 491 ms
OK     la segunda vez sale de cache, sin tocar la GPU  -> 1 ms (antes 491 ms)
OK     el audio cacheado es identico
OK     cambiar la frase regenera el audio y limpia el viejo
```

Y unitarias (`npm test`, 147 en total): 65 de `tts-text`, 35 de
`wake-phrases`, 15 de `speech-chunker`, 19 de `pcm`, 13 de `speech-player`.

Las de `speech-player` existen por un motivo concreto: es la única pieza del
camino de voz que **no se puede observar desde fuera**. Si su contabilidad
falla, el síntoma no es un error — es que la burbuja se queda colgada en
"hablando" para siempre, `busy` nunca vuelve a `null` y el VAD deja de
escuchar. Muda, sin un solo log. Hay un test dedicado al caso `total: 0` (el
agente contesta algo que al normalizar queda vacío), que es exactamente cómo se
llegaría a ese cuelgue.

### ⚠️ Un hallazgo del audio real: Whisper transcribió "Hey" como "E."

Con la frase larga *"Hey Hermes, agenda una reunión para mañana a las tres de la
tarde"*, Whisper devolvió literalmente `"E. Hermes agenda una reunión..."` y la
detección **falló en silencio**. Ya había pasado antes con `"Hay"` y `"Ay"` (la
*misma* frase sintética sale distinta en pasadas distintas), así que esto no es
un caso raro: es que el "hey" inglés no tiene una grafía estable en español.

`WAKE_PREFIXES` se amplió con `e`, `he`, `ei`, `hei`, `hi`, `ai`. El criterio
para admitir una variante es que **no sea una palabra que alguien diría de forma
natural justo antes de mencionar a Hermes** — por eso no entran `a`, `y`, `de`
ni `con` (*"voy a preguntarle a Hermes algo"* no debe despertarlo). Se prefiere
fallar por no despertar (el señor repite la frase) antes que por despertar solo:
un falso positivo gasta API de verdad y puede mandarle basura al agente.

Si vuelve a pasar con otra grafía, el log `[bubble] oi "..." -> no es la frase
de despertar` lo dirá exactamente — para eso está.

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
- Historial: al abrir, la app arranca sesión nueva; no reengancha la de la
  última vez que se cerró de verdad (con "Salir").
- Manos libres *además* del clic, con un motor de wake-word 100% local
  (Porcupine/openWakeWord) — requiere que el señor cree una cuenta o entrene un
  modelo a medida, ver § "Sobre un motor de wake-word de verdad".
- Decidir si se borra `src/wake-phrases.js` + `test/wake-phrases*.js`, hoy sin
  usar. Se conservan porque cuando se desconectaron **aún no estaban
  commiteados** y borrarlos habría sido irrecuperable.
- Mascota/imagen propia para la burbuja en vez del círculo actual (lo que
  pidió el señor para "más adelante").
- Abrir el túnel automáticamente al arrancar: hoy la burbuja nace en rojo
  punteado y no se deja activar hasta que se pulsa "Conectar" en la ventana
  principal, que es una friction real para algo que se usa con un clic.
- Posible ajuste fino de `VAD_THRESHOLD`/`SILENCE_END_MS`/`IDLE_TIMEOUT_MS` en
  `bubble.js` una vez probado con el micrófono y el cuarto reales del señor. Los
  logs `[bubble] nivel ambiente` y `pico RMS` están puestos precisamente para
  poder hacerlo con datos.
- **El suelo de latencia que queda son los ~3 s del primer token del agente**
  (ver § "Lo que ya NO se puede mejorar desde aquí"). Si eso molesta, la
  palanca es el modelo en `config.yaml` de Hermes, no la voz.
- Modelo de habla continua (full-duplex): hoy sigue siendo por turnos — el
  micrófono se ignora mientras Hermes habla, para no oírse a sí mismo.

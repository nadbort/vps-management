'use strict';
/**
 * Proceso principal de Electron.
 *
 * Concentra TODO lo privilegiado:
 *   - el tunel SSH hacia el VPS,
 *   - la API key (nunca llega al renderer),
 *   - las llamadas HTTP, delegadas en `HermesClient`.
 *
 * El renderer solo pinta y captura el microfono; se comunica por IPC.
 */
const { app, BrowserWindow, ipcMain, shell, Menu, screen, session } = require('electron');
const { execFile } = require('child_process');
const fs = require('fs');
const path = require('path');

const { HermesClient } = require('./hermes-client');
const { Tunnel } = require('./tunnel');
const { KokoroClient, DEFAULT_URL: KOKORO_URL, DEFAULT_VOICE: KOKORO_VOICE } = require('./kokoro-client');
const { KokoroSidecar } = require('./kokoro-sidecar');
const { normalizeForTts } = require('./tts-text');
const { createSpeechChunker } = require('./speech-chunker');
const { ensureChimes, loadCachedChimes, PHRASES: CHIME_PHRASES } = require('./chimes');

// Ruta al server.py del proyecto de doblaje local (independiente de este
// repo — ver kokoro-sidecar.js). Configurable via config.json
// (`kokoroServerScript`) por si esa carpeta cambia de sitio algun dia; nunca
// hay que tocar el codigo de alla, solo esta ruta.
const DEFAULT_KOKORO_SERVER_SCRIPT = path.join(
  'C:', 'soniox-translation-demo', 'desktop-app-local-ai', 'local-ai-server', 'server.py'
);

/** Log con marca de tiempo al stdout del proceso principal. */
function log(...args) {
  const t = new Date().toISOString().slice(11, 23);
  console.log(`[${t}]`, ...args);
}

// Puertos LOCALES del tunel. Deliberadamente distintos a los del VPS (9120/9121)
// para no chocar con nada que corra en esta maquina.
const LOCAL_API_PORT = 19120;
const LOCAL_VOICE_PORT = 19121;
const REMOTE_API_PORT = 9120;
const REMOTE_VOICE_PORT = 9121;

const CONFIG_PATH = path.join(app.getPath('userData'), 'config.json');

let mainWindow = null;
let bubbleWindow = null;
let isQuitting = false;
let tunnelMgr = null;
let tunnelState = 'down'; // down | starting | up | error
let config = {
  sshHost: 'hetzner-vps',
  apiKey: '',
  // TTS: 'kokoro' usa la GPU de esta maquina (gratis, ~0.4 s, permite
  // respuestas largas completas); 'grok' usa el VPS (mismo que Telegram).
  // Con 'kokoro', si el sidecar no responde se cae a 'grok' automaticamente.
  ttsProvider: 'kokoro',
  kokoroUrl: KOKORO_URL,
  kokoroVoice: KOKORO_VOICE,
  kokoroServerScript: DEFAULT_KOKORO_SERVER_SCRIPT,
  bubblePosition: null, // {x,y} — null hasta que el señor la arrastre una vez
};
let client = null;
let kokoro = null;
let kokoroSidecarMgr = null;

// Acuses pregrabados de la burbuja, en memoria: {wake: {audio, mime}, sleep: ...}.
// Ver chimes.js — se graban una vez con Kokoro y se cachean en disco.
let chimes = {};

// Precalentado + grabacion de acuses. Se guarda la promesa para que las
// llamadas repetidas (el sidecar avisa 'up', y ademas el renderer pide
// warmup al conectar) compartan UN solo trabajo en vez de encadenar dos
// cargas de modelo de 30 s cada una.
let warmUpPromise = null;

// Cada peticion hablada lleva un numero de generacion. Si el señor corta la
// voz ("Gracias Hermes", el boton ✕, o simplemente pregunta otra cosa), esto
// sube y los fragmentos que ya estaban sintetizandose se descartan al salir
// del horno en vez de sonar encima de lo nuevo.
let speakGen = 0;

// Una sola sesion de Hermes compartida por la ventana principal Y la burbuja
// flotante, para que escribir y hablar en manos libres sean UNA conversacion
// continua, no dos hilos separados. Se crea perezosamente en ensureSession().
let sharedSessionId = null;

async function ensureSession() {
  if (!sharedSessionId) {
    const s = await client.createSession('Escritorio');
    sharedSessionId = s.id;
  }
  return sharedSessionId;
}

function rebuildClient() {
  client = new HermesClient({
    apiPort: LOCAL_API_PORT,
    voicePort: LOCAL_VOICE_PORT,
    apiKey: config.apiKey,
  });
  kokoro = new KokoroClient({ baseUrl: config.kokoroUrl, voice: config.kokoroVoice });
}

/**
 * Arranca (o reutiliza) el sidecar de Kokoro en cuanto abre la app de
 * Hermes — no hace falta que el señor corra `python server.py` a mano. Si el
 * proyecto de doblaje ya lo tenia corriendo, se reutiliza sin relanzarlo; si
 * python no esta en el PATH o falta alguna dependencia, el arranque falla en
 * 'error' y la sintesis de voz cae sola al Grok del VPS (ver 'voice:tts') —
 * el resto de la app funciona igual.
 */
function startKokoroSidecar() {
  if (kokoroSidecarMgr && kokoroSidecarMgr.state === 'starting') return;
  kokoroSidecarMgr = new KokoroSidecar({
    serverScript: config.kokoroServerScript,
    port: 18765,
    probe: () => kokoro.isReady(),
    onState: (state, detail) => {
      send('kokoro:state', { state, detail });
      sendToBubble('kokoro:state', { state, detail });
      // En cuanto el sidecar responde, se carga el modelo y se graban los
      // acuses. Antes esto lo disparaba el renderer al conectar el tunel, lo
      // que ataba algo 100% local (la GPU de esta maquina) a algo que no tiene
      // nada que ver (el SSH al VPS): si el señor no pulsaba "Conectar", la
      // burbuja se quedaba sin acuses y con Kokoro frio.
      if (state === 'up') warmUpTts();
    },
    log,
  });
  kokoroSidecarMgr.start().catch((err) => {
    log('[main] KokoroSidecar.start() rechazo inesperadamente:', err);
    const payload = { state: 'error', detail: `Fallo inesperado: ${err && err.message}` };
    send('kokoro:state', payload);
    sendToBubble('kokoro:state', payload);
  });
}

function stopKokoroSidecar() {
  if (kokoroSidecarMgr) {
    kokoroSidecarMgr.stop();
    kokoroSidecarMgr = null;
  }
}

// ------------------------------------------------------------------- voz ----

function chimesDir() {
  return path.join(app.getPath('userData'), 'chimes');
}

/**
 * Carga el modelo de Kokoro en la GPU y graba los acuses de la burbuja.
 *
 * Idempotente: la primera llamada hace el trabajo, las siguientes esperan a la
 * misma promesa. Si falla, se limpia para que un intento posterior (p.ej. tras
 * arrancar el sidecar a mano) pueda reintentarlo.
 */
function warmUpTts() {
  if (warmUpPromise) return warmUpPromise;

  warmUpPromise = (async () => {
    if (config.ttsProvider !== 'kokoro') return { ok: false, reason: 'el proveedor de TTS no es kokoro' };
    if (!(await kokoro.isReady())) return { ok: false, reason: 'el sidecar de Kokoro no responde' };

    const t0 = Date.now();
    await kokoro.warmUp();
    const seconds = Number(((Date.now() - t0) / 1000).toFixed(1));
    log(`[tts] Kokoro precalentado en ${seconds}s`);

    // Con el modelo ya caliente, grabar los acuses que falten cuesta ~0.1 s
    // cada uno. Los que ya estaban en disco se cargaron al arrancar la app
    // (ver chimesDir/loadCachedChimes) — esto solo completa lo que falte.
    chimes = await ensureChimes({ dir: chimesDir(), kokoro, log });
    sendToBubble('chimes:ready', { names: Object.keys(chimes) });

    return { ok: true, seconds };
  })().catch((err) => {
    log('[tts] fallo al precalentar Kokoro:', err.message);
    warmUpPromise = null; // se permite reintentar
    return { ok: false, reason: err.message };
  });

  return warmUpPromise;
}

/**
 * Sintetiza UN texto ya normalizado. Kokoro local si esta disponible (gratis,
 * ~0.15 s), con respaldo automatico al Grok del VPS si el sidecar no responde.
 *
 * Se midio la alternativa obvia —el mismo Kokoro servido por OpenRouter
 * (`hexgrad/kokoro-82m`)— y sale entre 2.4 s y 8.5 s por llamada incluso
 * midiendo desde el VPS, o sea 30-60x mas lento que el local, y encima de
 * pago. El modelo es el mismo; lo que se paga es la red y la cola del
 * proveedor. No merece la pena para nada.
 */
async function ttsOnce(hablado) {
  if (config.ttsProvider === 'kokoro') {
    if (await kokoro.isReady()) {
      const t0 = Date.now();
      const wav = await kokoro.synthesize(hablado);
      log(`[tts] kokoro local: ${hablado.length} chars en ${((Date.now() - t0) / 1000).toFixed(2)}s`);
      return { audio: wav, mime: 'audio/wav', provider: 'kokoro' };
    }
    log('[tts] el sidecar de Kokoro no responde; me caigo al Grok del VPS');
    send('tts:provider', { provider: 'grok', reason: 'Kokoro local no disponible' });
  }

  const t0 = Date.now();
  const mp3 = await client.synthesize(hablado);
  log(`[tts] grok (VPS): ${hablado.length} chars en ${((Date.now() - t0) / 1000).toFixed(2)}s`);
  return { audio: mp3, mime: 'audio/mpeg', provider: 'grok' };
}

// ---------------------------------------------------------------- config ---

function loadConfig() {
  try {
    config = Object.assign(config, JSON.parse(fs.readFileSync(CONFIG_PATH, 'utf8')));
  } catch {
    /* primera ejecucion: se queda con los valores por defecto */
  }
  rebuildClient();
}

function saveConfig() {
  fs.mkdirSync(path.dirname(CONFIG_PATH), { recursive: true });
  fs.writeFileSync(CONFIG_PATH, JSON.stringify(config, null, 2), { mode: 0o600 });
  rebuildClient();
}

// ---------------------------------------------------------------- tunel ----

/** Manda un evento a la ventana principal (chat, tunel, TTS...). */
function send(channel, payload) {
  if (!mainWindow || mainWindow.isDestroyed()) {
    log(`[main] NO se pudo enviar '${channel}': no hay ventana viva`);
    return;
  }
  mainWindow.webContents.send(channel, payload);
}

/** Manda un evento a la burbuja flotante (estado del sidecar de Kokoro, etc). */
function sendToBubble(channel, payload) {
  if (!bubbleWindow || bubbleWindow.isDestroyed()) return;
  bubbleWindow.webContents.send(channel, payload);
}

function showMainWindow() {
  if (!mainWindow || mainWindow.isDestroyed()) return;
  if (mainWindow.isMinimized()) mainWindow.restore();
  mainWindow.show();
  mainWindow.focus();
}

function quitApp() {
  isQuitting = true;
  app.quit();
}


/**
 * ¿Hay ya un tunel utilizable en los puertos locales? Cubre tres casos reales:
 * otra instancia de la app abierta, un `ssh -L` lanzado a mano (p.ej. para
 * `npm run smoke`), o un ssh huerfano que sobrevivio a un cierre anormal.
 *
 * Exige que respondan LOS DOS servicios: si solo contesta uno, el tunel esta a
 * medias y reutilizarlo dejaria la voz rota sin explicacion.
 */
async function probeExistingTunnel() {
  await client.health();
  await client.voiceHealth();
  return true;
}

function startTunnel() {
  if (tunnelMgr && tunnelMgr.state === 'starting') {
    log('[main] ya hay un arranque de tunel en curso; ignoro el clic');
    return;
  }
  tunnelMgr = new Tunnel({
    sshHost: config.sshHost,
    forwards: [
      [LOCAL_API_PORT, REMOTE_API_PORT],
      [LOCAL_VOICE_PORT, REMOTE_VOICE_PORT],
    ],
    probe: probeExistingTunnel,
    onState: (state, detail) => {
      tunnelState = state;
      send('tunnel:state', { state, detail });
      // La burbuja tambien lo necesita: sin tunel no hay transcripcion, asi que
      // debe mostrarse "sin conexion" en vez de fingir que escucha y fallar en
      // silencio con cada ruido del cuarto.
      sendToBubble('tunnel:state', { state, detail });
    },
    log,
  });
  // `start()` esta garantizado que no rechaza (ver tunnel.js), pero ponemos el
  // catch igualmente: una promesa rechazada sin manejar aqui dejaria la
  // interfaz colgada en "Abriendo tunel..." para siempre y sin ningun log.
  tunnelMgr.start().catch((err) => {
    log('[main] start() rechazo inesperadamente:', err);
    tunnelState = 'error';
    send('tunnel:state', { state: 'error', detail: `Fallo inesperado: ${err && err.message}` });
  });
}

function stopTunnel() {
  if (tunnelMgr) {
    tunnelMgr.stop();
    tunnelMgr = null;
  }
  tunnelState = 'down';
}

// ------------------------------------------------------------------ IPC ----

ipcMain.handle('config:get', () => ({
  sshHost: config.sshHost,
  hasApiKey: Boolean(config.apiKey),
  tunnelState,
}));

ipcMain.handle('config:set', (_e, patch) => {
  if (typeof patch.sshHost === 'string' && patch.sshHost.trim()) config.sshHost = patch.sshHost.trim();
  if (typeof patch.apiKey === 'string' && patch.apiKey.trim()) config.apiKey = patch.apiKey.trim();
  saveConfig();
  return { ok: true };
});

/**
 * Lee la API key directamente del VPS por SSH. Evita copiarla a mano — y de
 * paso confirma que el acceso SSH funciona antes de intentar el tunel.
 */
ipcMain.handle('config:fetchKey', () =>
  new Promise((resolve) => {
    execFile(
      'ssh',
      ['-o', 'BatchMode=yes', config.sshHost, "grep '^API_SERVER_KEY=' /root/.hermes/.env | cut -d= -f2"],
      { timeout: 20000, windowsHide: true },
      (err, stdout, stderr) => {
        if (err) return resolve({ ok: false, error: (stderr || err.message).trim().slice(0, 300) });
        const key = (stdout || '').trim();
        if (!key) return resolve({ ok: false, error: 'El VPS no devolvio ninguna API_SERVER_KEY.' });
        config.apiKey = key;
        saveConfig();
        resolve({ ok: true });
      }
    );
  })
);

ipcMain.handle('tunnel:start', () => {
  startTunnel(); // deliberadamente sin await: el estado llega por 'tunnel:state'
  return { ok: true };
});

ipcMain.handle('tunnel:stop', () => {
  stopTunnel();
  return { ok: true };
});

ipcMain.handle('session:ensure', async () => ({ id: await ensureSession() }));

/** El boton "Nueva" de la ventana principal: rota la sesion compartida. */
ipcMain.handle('session:new', async () => {
  sharedSessionId = null;
  return { id: await ensureSession() };
});

/**
 * Chat con streaming. Ya NO recibe `sessionId` del renderer que llama — usa
 * siempre la sesion COMPARTIDA (ver `ensureSession`), para que la ventana
 * principal y la burbuja de manos libres hablen con el mismo Hermes, en la
 * misma conversacion, sin importar quien mando el mensaje. Los deltas
 * siempre se reflejan en la ventana principal (aunque este oculta) para que
 * al reabrirla el señor vea el intercambio manos-libres ya en el historial.
 */
ipcMain.handle('chat:send', async (_e, { message }) => {
  const sessionId = await ensureSession();
  return client.streamChat(sessionId, message, {
    onDelta: (delta) => send('chat:delta', { delta }),
    onTool: (tool) => send('chat:tool', { tool }),
  });
});

/**
 * Igual que 'chat:send', pero HABLANDO por frases mientras la respuesta llega.
 *
 * Este es el cambio que de verdad baja la espera. El camino viejo era:
 *
 *   [agente escribe TODO] -> [TTS de TODO] -> primera palabra
 *
 * o sea que el señor esperaba la suma de las dos cosas (~7 s en una respuesta
 * de 600 caracteres). Ahora, en cuanto hay UNA frase cerrada se sintetiza y se
 * manda al renderer, que la reproduce mientras aqui se va sintetizando la
 * siguiente:
 *
 *   [1a frase] -> [TTS] -> primera palabra   (~1.3 s)
 *                          y el resto se solapa con la reproduccion
 *
 * La sintesis va EN SERIE (`chain`) a proposito: el worker de Kokoro atiende de
 * uno en uno igualmente, y encadenar garantiza que los fragmentos salgan en
 * orden sin tener que reordenarlos.
 *
 * Los fragmentos van al `sender` que pidio el turno (burbuja o ventana), pero
 * los deltas de TEXTO siguen yendo siempre a la ventana principal, para que el
 * historial quede completo aunque hablara la burbuja con la ventana oculta.
 */
ipcMain.handle('chat:send-spoken', async (event, { message }) => {
  const sessionId = await ensureSession();
  const wc = event.sender;
  const gen = ++speakGen;
  const chunker = createSpeechChunker();

  let seq = 0;
  let chain = Promise.resolve();

  const queueChunk = (piece) => {
    const mySeq = seq++;
    chain = chain.then(async () => {
      if (gen !== speakGen) return; // el señor corto: este fragmento ya no vale
      const hablado = normalizeForTts(piece);
      if (!hablado) return;
      try {
        const audio = await ttsOnce(hablado);
        if (gen !== speakGen || wc.isDestroyed()) return;
        wc.send('voice:chunk', { seq: mySeq, audio: audio.audio, mime: audio.mime });
      } catch (err) {
        // Un fragmento perdido no debe tumbar el resto de la respuesta.
        log(`[tts] fallo el fragmento ${mySeq}: ${err.message}`);
      }
    });
  };

  try {
    const reply = await client.streamChat(sessionId, message, {
      onDelta: (delta) => {
        send('chat:delta', { delta });
        for (const piece of chunker.push(delta)) queueChunk(piece);
      },
      onTool: (tool) => send('chat:tool', { tool }),
    });

    for (const piece of chunker.flush()) queueChunk(piece);
    await chain;
    if (gen === speakGen && !wc.isDestroyed()) wc.send('voice:chunk-end', { total: seq });
    return reply;
  } catch (err) {
    // Sin este avise, el renderer se quedaria esperando un 'voice:chunk-end'
    // que no va a llegar nunca, y la burbuja se quedaria colgada en 'hablando'.
    if (gen === speakGen && !wc.isDestroyed()) wc.send('voice:chunk-end', { total: seq });
    throw err;
  }
});

/**
 * La burbuja transcribe lo que el señor dijo ANTES de mandarlo al chat; esto
 * solo lo refleja como mensaje de usuario en la ventana principal (que hace
 * ella misma cuando escribe/graba directamente, sin pasar por aqui).
 */
ipcMain.on('chat:user-message', (_e, { text }) => {
  send('chat:incoming-user-message', { text });
});

/**
 * Menu contextual de la burbuja (click derecho): mostrar, nueva conversacion,
 * salir.
 *
 * Desde que el clic IZQUIERDO es el interruptor de la escucha, este menu es la
 * unica via para volver a la ventana principal — de ahi que "Mostrar Hermes"
 * vaya primero.
 */
ipcMain.on('bubble:context-menu', () => {
  const menu = Menu.buildFromTemplate([
    { label: 'Mostrar Hermes', click: showMainWindow },
    { label: 'Nueva conversación', click: () => { sharedSessionId = null; } },
    { type: 'separator' },
    { label: 'Salir', click: quitApp },
  ]);
  menu.popup({ window: bubbleWindow || undefined });
});

ipcMain.handle('voice:stt', (_e, { buffer, mimeType }) => client.transcribe(buffer, mimeType || 'audio/webm'));

/**
 * Sintetiza la respuesta del agente.
 *
 * ⚠️ El texto se NORMALIZA antes de sintetizar (markdown fuera, tablas a
 * frases, simbolos fuera, cifras a palabras) porque Kokoro lee fatal los
 * numeros y deletrea la puntuacion de markdown. Lo que se pinta en el chat NO
 * pasa por aqui: conserva su formato, sus tablas y sus cifras — son dos
 * caminos distintos a proposito.
 *
 * Proveedor: Kokoro local si esta disponible (gratis, ~0.4 s, sin condensar),
 * con respaldo automatico al Grok del VPS si el sidecar no responde.
 */
ipcMain.handle('voice:tts', async (_e, { text }) => {
  const hablado = normalizeForTts(text);
  if (!hablado) throw new Error('No queda nada que leer tras normalizar el texto');
  return ttsOnce(hablado);
});

/**
 * Acuse pregrabado ('wake' | 'sleep'). Devuelve el WAV desde memoria, asi que
 * la burbuja lo tiene en el mismo milisegundo en que lo pide — sin GPU, sin
 * red, y sin depender de que el modelo este caliente. Ver chimes.js.
 */
ipcMain.handle('voice:chime', (_e, { name }) =>
  // Si aun no esta grabado (Kokoro frio o caido) se devuelve la FRASE, para que
  // la burbuja pueda sintetizarla al vuelo. Asi el texto de los acuses vive en
  // un solo sitio (chimes.js) en vez de estar copiado en el renderer.
  chimes[name] || { phrase: CHIME_PHRASES[name] || null }
);

/** Corta la voz en curso e invalida los fragmentos que aun se sintetizaban. */
ipcMain.on('voice:stop', () => {
  speakGen += 1;
});

/** Precalienta Kokoro para que la primera respuesta no pague los ~30 s. */
ipcMain.handle('voice:warmup', () => warmUpTts());

// ---------------------------------------------------------------- ventana --

function createWindow() {
  mainWindow = new BrowserWindow({
    width: 980,
    height: 760,
    minWidth: 620,
    minHeight: 480,
    backgroundColor: '#12100e',
    title: 'Hermes',
    webPreferences: {
      preload: path.join(__dirname, 'preload.js'),
      contextIsolation: true,
      nodeIntegration: false,
      sandbox: false,
    },
  });

  mainWindow.setMenuBarVisibility(false);

  // Cerrar la ventana (la X) NO cierra la app: solo la oculta. La burbuja
  // flotante — y la escucha en manos libres que corre dentro de ella — debe
  // seguir viva aunque el señor cierre la ventana de chat. Salir de verdad se
  // hace desde el menu contextual de la burbuja ("Salir"), que marca
  // isQuitting antes de llamar a app.quit().
  mainWindow.on('close', (event) => {
    if (!isQuitting) {
      event.preventDefault();
      mainWindow.hide();
    }
  });

  // La consola del renderer va a DevTools, no al terminal. Sin esto, un error
  // en el renderer (que es donde vive toda la interfaz) es completamente
  // invisible desde `npm start` — justo el punto ciego que hizo indiagnosticable
  // el cuelgue de "Abriendo tunel...".
  mainWindow.webContents.on('console-message', (_e, level, message, line, sourceId) => {
    const tag = ['debug', 'info', 'warn', 'error'][level] || 'log';
    const where = sourceId ? ` (${String(sourceId).split('/').pop()}:${line})` : '';
    log(`[renderer:${tag}]${where} ${message}`);
  });

  mainWindow.webContents.on('preload-error', (_e, preloadPath, error) => {
    log(`[main] ERROR en el preload ${preloadPath}: ${error && error.message}`);
  });

  mainWindow.webContents.on('render-process-gone', (_e, details) => {
    log(`[main] el renderer murio: ${JSON.stringify(details)}`);
  });

  mainWindow.loadFile(path.join(__dirname, 'renderer', 'index.html'));

  if (process.argv.includes('--dev')) mainWindow.webContents.openDevTools({ mode: 'detach' });

  // Solo para depurar: dispara "Conectar" solo, sin tener que pulsar nada.
  if (process.argv.includes('--auto-connect')) {
    mainWindow.webContents.once('did-finish-load', () => {
      log('[main] --auto-connect: lanzando el tunel sin esperar al clic');
      setTimeout(startTunnel, 500);
    });
  }

  // Cualquier enlace externo va al navegador, nunca dentro de la app.
  mainWindow.webContents.setWindowOpenHandler(({ url }) => {
    shell.openExternal(url);
    return { action: 'deny' };
  });

}

/**
 * Ventana flotante (el "bubble"): un circulo sin marco, siempre encima de
 * todo, que escucha "Hey Hermes" y "Gracias Hermes". Ver bubble.js para el
 * VAD y la maquina de estados; esta funcion solo crea la ventana.
 *
 * ⚠️ "Siempre encima de todo" tiene un limite conocido y universal: un juego
 * en pantalla completa EXCLUSIVA (DirectX) puede seguir tapando cualquier
 * ventana, sin importar el nivel de alwaysOnTop — es una limitacion del
 * driver/SO, no de esta app (le pasa igual a overlays de Discord, MSI
 * Afterburner, etc. — solo se sortea con hooks especificos por juego, fuera
 * de alcance aqui).
 */
function createBubbleWindow() {
  const size = 92;
  const pos = config.bubblePosition || defaultBubblePosition(size);

  bubbleWindow = new BrowserWindow({
    width: size,
    height: size,
    x: pos.x,
    y: pos.y,
    frame: false,
    transparent: true,
    resizable: false,
    movable: true,
    fullscreenable: false,
    hasShadow: false,
    skipTaskbar: true,
    alwaysOnTop: true,
    backgroundColor: '#00000000',
    webPreferences: {
      preload: path.join(__dirname, 'preload.js'),
      contextIsolation: true,
      nodeIntegration: false,
      sandbox: false,
    },
  });

  // 'screen-saver' es el nivel mas alto que ofrece Electron en Windows.
  bubbleWindow.setAlwaysOnTop(true, 'screen-saver');
  bubbleWindow.setVisibleOnAllWorkspaces(true, { visibleOnFullScreenWindows: true });

  bubbleWindow.webContents.on('console-message', (_e, level, message) => {
    const tag = ['debug', 'info', 'warn', 'error'][level] || 'log';
    log(`[bubble:${tag}] ${message}`);
  });

  bubbleWindow.webContents.on('render-process-gone', (_e, details) => {
    log(`[main] el renderer de la burbuja murio: ${JSON.stringify(details)}`);
    if (bubbleWindow && !bubbleWindow.isDestroyed()) bubbleWindow.destroy();
  });

  // Guarda la posicion si el señor la arrastra a otro sitio (con un pequeño
  // debounce: 'moved' puede disparar varias veces durante un mismo arrastre).
  let moveDebounce = null;
  bubbleWindow.on('moved', () => {
    clearTimeout(moveDebounce);
    moveDebounce = setTimeout(() => {
      if (!bubbleWindow || bubbleWindow.isDestroyed()) return;
      const [x, y] = bubbleWindow.getPosition();
      config.bubblePosition = { x, y };
      saveConfig();
    }, 400);
  });

  // Si el renderer de la burbuja se cae, se recrea sola — es el ancla de
  // "siempre flotando"; sin ella no queda ninguna forma de reabrir la app
  // salvo matando el proceso a mano.
  bubbleWindow.on('closed', () => {
    bubbleWindow = null;
    if (!isQuitting) {
      log('[main] la ventana burbuja se cerro inesperadamente; la recreo');
      createBubbleWindow();
    }
  });

  bubbleWindow.webContents.setWindowOpenHandler(() => ({ action: 'deny' }));
  bubbleWindow.loadFile(path.join(__dirname, 'renderer', 'bubble.html'));

  if (process.argv.includes('--dev')) bubbleWindow.webContents.openDevTools({ mode: 'detach' });
}

function defaultBubblePosition(size) {
  const { workArea } = screen.getPrimaryDisplay();
  const margin = 24;
  return {
    x: workArea.x + workArea.width - size - margin,
    y: workArea.y + workArea.height - size - margin,
  };
}

app.whenReady().then(() => {
  // A nivel de sesion (no de una ventana en particular): la ventana principal
  // Y la burbuja comparten la sesion por defecto, asi que esto cubre el
  // microfono de ambas sin depender de cual se creo primero.
  session.defaultSession.setPermissionRequestHandler((_wc, permission, callback) => {
    callback(permission === 'media');
  });

  loadConfig();

  // Los acuses ya grabados se cargan AHORA, no tras el precalentado: si no, los
  // primeros ~18 s de vida de la app se quedarian sin acuse en memoria (ver
  // loadCachedChimes). Es una lectura de disco de 130 KB, no cuesta nada.
  chimes = loadCachedChimes({ dir: chimesDir(), voice: config.kokoroVoice });
  if (Object.keys(chimes).length) log(`[chimes] cargados de cache: ${Object.keys(chimes).join(', ')}`);

  createWindow();
  createBubbleWindow();
  // Independiente del tunel/SSH: el sidecar es 100% local, asi que arranca
  // en cuanto abre la app, sin esperar a que el señor pulse "Conectar".
  startKokoroSidecar();
  app.on('activate', () => {
    if (BrowserWindow.getAllWindows().length === 0) {
      createWindow();
      createBubbleWindow();
    }
  });
});

app.on('window-all-closed', () => {
  // En el uso normal esto NUNCA se dispara solo: cerrar la ventana principal
  // ahora la oculta (ver mainWindow.on('close', ...)) y la burbuja se
  // recrea sola si se cae. Solo se llega aqui via el "Salir" del menu
  // contextual (isQuitting=true, quitApp() cierra ambas ventanas de verdad).
  stopTunnel();
  stopKokoroSidecar();
  if (process.platform !== 'darwin') app.quit();
});

app.on('before-quit', () => {
  isQuitting = true;
  stopTunnel();
  stopKokoroSidecar();
});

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
const { app, BrowserWindow, ipcMain, shell } = require('electron');
const { execFile } = require('child_process');
const fs = require('fs');
const path = require('path');

const { HermesClient } = require('./hermes-client');
const { Tunnel } = require('./tunnel');
const { KokoroClient, DEFAULT_URL: KOKORO_URL, DEFAULT_VOICE: KOKORO_VOICE } = require('./kokoro-client');
const { KokoroSidecar } = require('./kokoro-sidecar');
const { normalizeForTts } = require('./tts-text');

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
};
let client = null;
let kokoro = null;
let kokoroSidecarMgr = null;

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
    onState: (state, detail) => send('kokoro:state', { state, detail }),
    log,
  });
  kokoroSidecarMgr.start().catch((err) => {
    log('[main] KokoroSidecar.start() rechazo inesperadamente:', err);
    send('kokoro:state', { state: 'error', detail: `Fallo inesperado: ${err && err.message}` });
  });
}

function stopKokoroSidecar() {
  if (kokoroSidecarMgr) {
    kokoroSidecarMgr.stop();
    kokoroSidecarMgr = null;
  }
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

function send(channel, payload) {
  if (!mainWindow || mainWindow.isDestroyed()) {
    log(`[main] NO se pudo enviar '${channel}': no hay ventana viva`);
    return;
  }
  mainWindow.webContents.send(channel, payload);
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

ipcMain.handle('session:create', (_e, { title }) => client.createSession(title || 'Escritorio'));

ipcMain.handle('chat:send', (_e, { sessionId, message }) =>
  client.streamChat(sessionId, message, {
    onDelta: (delta) => send('chat:delta', { delta }),
    onTool: (tool) => send('chat:tool', { tool }),
  })
);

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
});

/** Precalienta Kokoro para que la primera respuesta no pague los ~30 s. */
ipcMain.handle('voice:warmup', async () => {
  if (config.ttsProvider !== 'kokoro') return { ok: false, reason: 'proveedor no es kokoro' };
  if (!(await kokoro.isReady())) return { ok: false, reason: 'sidecar no disponible' };
  try {
    const t0 = Date.now();
    await kokoro.warmUp();
    const secs = ((Date.now() - t0) / 1000).toFixed(1);
    log(`[tts] Kokoro precalentado en ${secs}s`);
    return { ok: true, seconds: Number(secs) };
  } catch (err) {
    log('[tts] fallo al precalentar Kokoro:', err.message);
    return { ok: false, reason: err.message };
  }
});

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

  // El microfono se pide desde el renderer; sin esto Electron lo deniega.
  mainWindow.webContents.session.setPermissionRequestHandler((_wc, permission, callback) => {
    callback(permission === 'media');
  });
}

app.whenReady().then(() => {
  loadConfig();
  createWindow();
  // Independiente del tunel/SSH: el sidecar es 100% local, asi que arranca
  // en cuanto abre la app, sin esperar a que el señor pulse "Conectar".
  startKokoroSidecar();
  app.on('activate', () => {
    if (BrowserWindow.getAllWindows().length === 0) createWindow();
  });
});

app.on('window-all-closed', () => {
  stopTunnel();
  stopKokoroSidecar();
  if (process.platform !== 'darwin') app.quit();
});

app.on('before-quit', () => {
  stopTunnel();
  stopKokoroSidecar();
});

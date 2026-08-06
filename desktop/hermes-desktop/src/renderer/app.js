'use strict';
/* Renderer: pinta la conversacion y captura el microfono. No conoce la API key
   ni habla directo con la red — todo pasa por IPC al proceso principal. */

const $ = (id) => document.getElementById(id);

const els = {
  setup: $('setup'),
  app: $('app'),
  sshHost: $('sshHost'),
  keyStatus: $('keyStatus'),
  fetchKey: $('fetchKey'),
  connect: $('connect'),
  setupError: $('setupError'),
  messages: $('messages'),
  input: $('input'),
  send: $('send'),
  ptt: $('ptt'),
  pttLabel: $('pttLabel'),
  status: $('status'),
  ttsToggle: $('ttsToggle'),
  kokoroStatus: $('kokoroStatus'),
  newSession: $('newSession'),
  toolStrip: $('toolStrip'),
};

// La sesion vive en el proceso principal (compartida con la burbuja de manos
// libres); aqui solo hace falta saber si YA hay una lista para usar.
let sessionReady = false;
let busy = false;
let recorder = null;
let chunks = [];

// Reproduce la respuesta por frases, en cuanto cada una llega sintetizada del
// proceso principal (speech-player.js, compartido con la burbuja).
const player = createSpeechPlayer({
  onError: (err) => addMessage(`No se pudo reproducir la voz: ${err.message}`, 'error'),
});

window.hermes.onVoiceChunk((payload) => player.accept(payload));
window.hermes.onVoiceChunkEnd((payload) => player.end(payload));

// ------------------------------------------------------------- mensajes ---

function addMessage(text, kind) {
  const div = document.createElement('div');
  div.className = `msg msg-${kind}`;
  div.textContent = text;
  els.messages.appendChild(div);
  els.messages.scrollTop = els.messages.scrollHeight;
  return div;
}

function setBusy(value) {
  busy = value;
  els.send.disabled = value;
  els.ptt.classList.toggle('busy', value);
  if (!value) els.toolStrip.hidden = true;
}

// --------------------------------------------------------------- setup ----

async function initSetup() {
  const cfg = await window.hermes.getConfig();
  els.sshHost.value = cfg.sshHost || 'hetzner-vps';
  updateKeyPill(cfg.hasApiKey);
}

function updateKeyPill(hasKey) {
  els.keyStatus.textContent = hasKey ? 'Credencial guardada' : 'Sin credencial';
  els.keyStatus.className = `pill ${hasKey ? 'pill-ok' : 'pill-warn'}`;
}

els.fetchKey.addEventListener('click', async () => {
  els.setupError.hidden = true;
  els.fetchKey.disabled = true;
  els.fetchKey.textContent = 'Consultando...';
  await window.hermes.setConfig({ sshHost: els.sshHost.value });
  const res = await window.hermes.fetchKeyFromVps();
  els.fetchKey.disabled = false;
  els.fetchKey.textContent = 'Obtener del VPS';
  if (res.ok) {
    updateKeyPill(true);
  } else {
    els.setupError.textContent = `No se pudo leer la credencial:\n${res.error}`;
    els.setupError.hidden = false;
  }
});

// Vigilante: si el proceso principal no dice NADA en 45 s, no dejamos el boton
// girando para siempre. Un cuelgue silencioso sin explicacion es peor que un
// error.
let connectWatchdog = null;

function armWatchdog() {
  clearTimeout(connectWatchdog);
  connectWatchdog = setTimeout(() => {
    els.connect.disabled = false;
    els.connect.textContent = 'Conectar';
    els.setupError.textContent =
      'El tunel no respondio en 45 segundos y no llego ningun error.\n\n' +
      'Revisa la consola donde lanzaste `npm start`: ahi salen las lineas [tunnel].\n' +
      'Comprueba tambien que `ssh ' + els.sshHost.value + '` funciona desde la terminal.';
    els.setupError.hidden = false;
  }, 45000);
}

function disarmWatchdog() {
  clearTimeout(connectWatchdog);
  connectWatchdog = null;
}

els.connect.addEventListener('click', async () => {
  els.setupError.hidden = true;
  const cfg = await window.hermes.getConfig();
  if (!cfg.hasApiKey) {
    els.setupError.textContent = 'Falta la credencial. Pulse "Obtener del VPS".';
    els.setupError.hidden = false;
    return;
  }
  await window.hermes.setConfig({ sshHost: els.sshHost.value });
  els.connect.disabled = true;
  els.connect.textContent = 'Abriendo tunel...';
  armWatchdog();
  await window.hermes.startTunnel();
});

window.hermes.onTunnelState(async ({ state, detail }) => {
  console.log(`onTunnelState recibido: state=${state}`);
  if (state === 'up' || state === 'error') disarmWatchdog();
  if (state === 'up') {
    els.setup.hidden = true;
    els.app.hidden = false;
    els.status.textContent = 'Conectado';
    els.status.className = 'pill pill-ok';
    if (!sessionReady) await startSession();
  } else if (state === 'error') {
    els.connect.disabled = false;
    els.connect.textContent = 'Conectar';
    els.status.textContent = 'Desconectado';
    els.status.className = 'pill pill-err';
    if (!els.app.hidden) {
      addMessage(`Se perdio la conexion con el VPS.\n${detail}`, 'error');
    } else {
      els.setupError.textContent = `No se pudo abrir el tunel:\n${detail}`;
      els.setupError.hidden = false;
    }
  } else if (state === 'starting') {
    els.status.textContent = 'Conectando...';
    els.status.className = 'pill pill-warn';
  }
});

/**
 * Abre (o rota, si `fresh`) la sesion COMPARTIDA con el proceso principal —
 * la misma que usa la burbuja de manos libres. `fresh=true` es el boton
 * "Nueva": fuerza una sesion nueva en vez de reutilizar la que ya haya.
 */
async function startSession(fresh = false) {
  try {
    await (fresh ? window.hermes.newSession() : window.hermes.ensureSession());
    sessionReady = true;
    addMessage('A su servicio, señor. Puede escribir, mantener pulsado "Hablar", o decir "Hey Hermes" desde cualquier parte.', 'note');
  } catch (err) {
    addMessage(`No se pudo abrir la sesion: ${err.message}`, 'error');
  }

  // Cargar el modelo de Kokoro en la GPU tarda ~30 s la primera vez. Se hace
  // ahora, en segundo plano, para que la primera respuesta hablada ya salga
  // en ~0.4 s en vez de hacer esperar al señor.
  window.hermes.warmUpTts().then((res) => {
    if (res && res.ok) console.log(`Kokoro precalentado en ${res.seconds}s`);
    else console.log(`Kokoro no precalentado: ${res && res.reason}`);
  });
}

els.newSession.addEventListener('click', async () => {
  if (busy) return;
  sessionReady = false;
  els.messages.innerHTML = '';
  await startSession(true);
});

// ---------------------------------------------------------------- chat ----

let streamingEl = null;

window.hermes.onDelta(({ delta }) => {
  if (!streamingEl) {
    streamingEl = addMessage('', 'agent');
    streamingEl.classList.add('caret');
  }
  streamingEl.textContent += delta;
  els.messages.scrollTop = els.messages.scrollHeight;
});

window.hermes.onTool(({ tool }) => {
  els.toolStrip.hidden = false;
  els.toolStrip.textContent = `Consultando ${tool}...`;
});

async function sendText(text) {
  const trimmed = (text || '').trim();
  if (!trimmed || busy || !sessionReady) return;

  addMessage(trimmed, 'user');
  els.input.value = '';
  els.input.style.height = 'auto';
  setBusy(true);
  streamingEl = null;

  // Con la voz activada se usa el camino HABLADO: el proceso principal trocea
  // la respuesta por frases y las va sintetizando mientras el agente escribe,
  // asi que Hermes empieza a hablar tras la primera frase en vez de tras la
  // ultima. Con la voz apagada no hay nada que sintetizar y se usa el camino
  // simple.
  const conVoz = els.ttsToggle.checked;
  const session = conVoz ? player.begin() : null;

  try {
    const reply = conVoz
      ? await window.hermes.sendMessageSpoken(trimmed)
      : await window.hermes.sendMessage(trimmed);
    if (streamingEl) {
      streamingEl.classList.remove('caret');
      if (reply) streamingEl.textContent = reply;
    } else if (reply) {
      addMessage(reply, 'agent');
    }
    if (session) await session.done;
  } catch (err) {
    if (session) player.abort();
    if (streamingEl) streamingEl.classList.remove('caret');
    addMessage(`Error: ${err.message}`, 'error');
  } finally {
    streamingEl = null;
    setBusy(false);
  }
}

els.send.addEventListener('click', () => sendText(els.input.value));

els.input.addEventListener('keydown', (e) => {
  if (e.key === 'Enter' && !e.shiftKey) {
    e.preventDefault();
    sendText(els.input.value);
  }
});

// Crece con el contenido, hasta el tope de CSS.
els.input.addEventListener('input', () => {
  els.input.style.height = 'auto';
  els.input.style.height = `${Math.min(els.input.scrollHeight, 160)}px`;
});

// ----------------------------------------------------------------- voz ----

// Apagar la voz a mitad de respuesta corta lo que suena Y lo que quedaba por
// sintetizar en el proceso principal — si no, la voz seguiria saliendo un rato
// despues de haberla apagado.
els.ttsToggle.addEventListener('change', () => {
  if (!els.ttsToggle.checked) {
    window.hermes.stopVoice();
    player.abort();
  }
});

// Si el sidecar local se cae a mitad de sesión, avisamos una sola vez en vez
// de dejar al señor preguntándose por qué cambió la voz.
window.hermes.onTtsProvider(({ provider, reason }) => {
  if (provider === 'grok') {
    addMessage(`Voz en la nube (${reason}). La respuesta se acortará para ahorrar API.`, 'note');
  }
});

// Lo que el señor dijo en manos libres (via la burbuja) se refleja aqui como
// si lo hubiera escrito el mismo, para que el historial de la ventana
// principal quede completo aunque estuviera oculta cuando paso.
window.hermes.onIncomingUserMessage(({ text }) => {
  addMessage(text, 'user');
  streamingEl = null;
});

// Estado del sidecar local de Kokoro, que la app arranca sola al abrir.
window.hermes.onKokoroState(({ state, detail }) => {
  if (state === 'starting') {
    els.kokoroStatus.hidden = false;
    els.kokoroStatus.className = 'pill pill-warn';
    els.kokoroStatus.textContent = 'Voz local: iniciando…';
  } else if (state === 'up') {
    els.kokoroStatus.hidden = false;
    els.kokoroStatus.className = 'pill pill-ok';
    els.kokoroStatus.textContent = 'Voz local lista';
  } else if (state === 'error') {
    els.kokoroStatus.hidden = false;
    els.kokoroStatus.className = 'pill pill-err';
    els.kokoroStatus.textContent = 'Voz local no disponible (se usará la nube)';
    els.kokoroStatus.title = detail || '';
  }
});

async function startRecording() {
  if (recorder || busy) return;
  try {
    const stream = await navigator.mediaDevices.getUserMedia({
      audio: { echoCancellation: true, noiseSuppression: true },
    });
    chunks = [];
    recorder = new MediaRecorder(stream, { mimeType: 'audio/webm' });
    recorder.ondataavailable = (e) => {
      if (e.data.size > 0) chunks.push(e.data);
    };
    recorder.onstop = async () => {
      stream.getTracks().forEach((t) => t.stop());
      const blob = new Blob(chunks, { type: 'audio/webm' });
      recorder = null;
      els.ptt.classList.remove('recording');
      els.pttLabel.textContent = 'Hablar';

      // Menos de ~0.3 s suele ser un clic accidental: no gastamos una llamada.
      if (blob.size < 4000) return;

      setBusy(true);
      els.pttLabel.textContent = 'Transcribiendo...';
      try {
        const arrayBuf = await blob.arrayBuffer();
        const text = await window.hermes.transcribe(arrayBuf, 'audio/webm');
        setBusy(false);
        els.pttLabel.textContent = 'Hablar';
        if (text && text.trim()) {
          await sendText(text);
        } else {
          addMessage('No se entendio el audio, señor.', 'note');
        }
      } catch (err) {
        setBusy(false);
        els.pttLabel.textContent = 'Hablar';
        addMessage(`Error al transcribir: ${err.message}`, 'error');
      }
    };
    recorder.start();
    els.ptt.classList.add('recording');
    els.pttLabel.textContent = 'Grabando...';
  } catch (err) {
    addMessage(`No se pudo acceder al microfono: ${err.message}`, 'error');
  }
}

function stopRecording() {
  if (recorder && recorder.state === 'recording') recorder.stop();
}

els.ptt.addEventListener('mousedown', startRecording);
els.ptt.addEventListener('mouseup', stopRecording);
els.ptt.addEventListener('mouseleave', stopRecording);

// Barra espaciadora como push-to-talk, salvo si esta escribiendo.
document.addEventListener('keydown', (e) => {
  if (e.code !== 'Space' || e.repeat) return;
  if (document.activeElement === els.input) return;
  e.preventDefault();
  startRecording();
});

document.addEventListener('keyup', (e) => {
  if (e.code !== 'Space') return;
  if (document.activeElement === els.input) return;
  e.preventDefault();
  stopRecording();
});

initSetup();

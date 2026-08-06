'use strict';
/**
 * Escucha en manos libres, activada CON UN CLIC en la burbuja.
 *
 *   burbuja negra y blanca  →  clic  →  VERDE (escuchando)  →  clic  →  negra
 *
 * Vive en la burbuja porque es la unica superficie que SIEMPRE esta viva
 * mientras la app corre (la ventana principal se oculta al cerrarla, ver
 * main.js).
 *
 * ⚠️ Antes esto se activaba diciendo "Hey Hermes" y se cerraba con "Gracias
 * Hermes". El clic no es solo mas comodo: elimina de raiz el peor problema del
 * diseño anterior. Para oir "Hey Hermes" habia que transcribir CADA ruido que
 * el VAD confundiera con habla, aunque no fuera para Hermes — con costo real de
 * API y mandando a la nube audio del cuarto que nadie le habia pedido enviar.
 * En una prueba real, un video de YouTube de fondo acabo transcrito y enviado
 * al agente como una orden. Con el clic, la app esta COMPLETAMENTE SORDA hasta
 * que el señor decide lo contrario: cero transcripciones no solicitadas, cero
 * gasto en reposo, y el estado siempre visible en el color de la burbuja.
 *
 * Arquitectura de la escucha (solo mientras esta en verde):
 *   1. Captura continua a PCM crudo con PRE-ROLL (pcm.js + capture-worklet.js):
 *      el microfono se graba en un buffer circular de medio segundo, asi que
 *      cuando el VAD decide "esto es voz" el arranque de la frase YA esta
 *      grabado.
 *   2. VAD local — mide volumen, gratis, nunca sale del equipo. Decide cuando
 *      alguien empieza y termina de hablar.
 *   3. La frase se transcribe con el mismo Whisper que usa push-to-talk.
 *   4. El texto se manda como orden, y la respuesta se va hablando por frases
 *      (speech-chunker.js en el main, speech-player.js aqui).
 */

const els = {
  bubble: document.getElementById('bubble'),
};

// ─── Constantes de VAD — valores de partida, calibrables con los logs que
// esta misma pantalla escribe ("nivel ambiente", "pico RMS") ────────────────
const VAD_THRESHOLD = 0.02; // RMS 0..1 — subir si dispara con ruido de fondo
const SPEECH_START_BLOCKS = 3; // bloques de ~21 ms sostenidos = "empezo a hablar"
const SILENCE_END_MS = 900; // silencio sostenido para cerrar la frase
const MIN_SPEECH_MS = 250; // menos voz que esto: ruido/click, se descarta
const MAX_UTTERANCE_MS = 20000; // tope duro (musica/TV de fondo sin silencio)

// ⚠️ El pre-roll es la correccion de un fallo real, no una mejora cosmetica.
// Antes se empezaba a grabar DESPUES de detectar voz, o sea ~200-300 ms tarde,
// y se perdia el arranque de la frase. Con el buffer circular se rebobina medio
// segundo y la frase llega entera. Sigue importando con el clic: la primera
// palabra que diga el señor tras pulsar es tan vulnerable como lo era "Hey".
const PRE_ROLL_MS = 600;

// Whisper trabaja a 16 kHz. Mandar 48 kHz no mejora la transcripcion y
// triplica lo que sube por el tunel.
const STT_SAMPLE_RATE = 16000;

// ⚠️ Si el señor activa la escucha y se va (o se olvida), CUALQUIER sonido que
// el VAD confunda con habla se manda como si fuera una orden real. Se encontro
// de la peor forma posible: en una prueba, un video de YouTube sonando de fondo
// quedo transcrito y se le mando a Hermes DOS VECES seguidas. Pasado este
// tiempo sin una frase nueva, la burbuja se apaga sola y vuelve a negro — el
// señor lo VE, que es la diferencia con antes.
const IDLE_TIMEOUT_MS = 45000;

// Cada cuanto se informa del nivel de ruido ambiente. Es la unica forma que
// tiene el señor (o yo) de calibrar VAD_THRESHOLD para su microfono y su
// cuarto: sin esto, "no me oye" y "te oye pero no entiende" son
// indistinguibles desde fuera.
const AMBIENT_REPORT_MS = 20000;

// 'starting'  — arrancando, aun sin microfono
// 'error'     — sin acceso al microfono (no hay nada que hacer)
// 'offline'   — sin tunel: no se puede transcribir, asi que no se deja activar
// 'idle'      — negra y blanca: SORDA. No graba, no transcribe, no gasta nada.
// 'listening' — verde: escuchando ordenes.
let mode = 'starting';
let busy = null; // null | 'processing' | 'speaking'
let capturing = false;
let tunnelUp = false;

let audioCtx = null;
let micStream = null;
let ring = null;
let preRollSamples = 0;

let utteranceBlocks = [];
let speechSampleCount = 0;
let totalSampleCount = 0;
let peakLevel = 0;
let silenceStartedAt = null;
let speechBlocks = 0;
let lastActivityAt = 0;

let ambientPeak = 0;
let ambientReportedAt = Date.now();

const chimeCache = {};

const player = createSpeechPlayer({
  onError: (err) => console.warn(`[bubble] reproduccion: ${err.message}`),
});

// ─── pintado ────────────────────────────────────────────────────────────

const TITLES = {
  starting: 'Hermes: iniciando…',
  error: 'Hermes: sin acceso al microfono',
  offline: 'Hermes: sin conexion con el VPS — clic derecho › Mostrar Hermes › Conectar',
  idle: 'Pulse para que Hermes escuche',
  listening: 'Escuchando… pulse otra vez para terminar',
};

function paint() {
  const classes = ['bubble-core', `mode-${mode}`];
  if (busy) classes.push(`busy-${busy}`);
  if (capturing) classes.push('recording');
  els.bubble.className = classes.join(' ');
  els.bubble.title = TITLES[mode] || 'Hermes';
}

function setMode(next) {
  if (mode === next) return;
  mode = next;
  paint();
}

// ─── arranque: microfono + captura continua ─────────────────────────────

async function init() {
  try {
    micStream = await navigator.mediaDevices.getUserMedia({
      audio: { echoCancellation: true, noiseSuppression: true, autoGainControl: true },
    });
  } catch (err) {
    setMode('error');
    els.bubble.title = `Sin acceso al microfono: ${err.message}`;
    console.error(`[bubble] sin microfono: ${err.message}`);
    return;
  }

  audioCtx = new AudioContext();
  const source = audioCtx.createMediaStreamSource(micStream);

  preRollSamples = Math.round((PRE_ROLL_MS / 1000) * audioCtx.sampleRate);
  ring = createRingBuffer(preRollSamples);

  await attachCapture(source);

  // El estado del tunel puede haberse puesto en 'up' antes de que esta ventana
  // acabara de cargar, asi que no basta con escuchar el evento: hay que
  // preguntar el estado actual.
  try {
    const cfg = await window.hermes.getConfig();
    tunnelUp = cfg.tunnelState === 'up';
  } catch {
    tunnelUp = false;
  }

  setMode(tunnelUp ? 'idle' : 'offline');
  console.log(`[bubble] listo a ${audioCtx.sampleRate} Hz, pre-roll ${PRE_ROLL_MS} ms, umbral ${VAD_THRESHOLD}`);
}

/**
 * Engancha la captura. Se intenta con AudioWorklet (lo correcto y lo que no
 * esta deprecado) y se cae a ScriptProcessorNode si el worklet no carga — la
 * CSP de esta pagina o un cambio de Chromium podrian bloquear `addModule`, y
 * quedarse sin captura sordo y en silencio es el peor resultado posible.
 *
 * El grafo se deja montado SIEMPRE, tambien en negro: los bloques se descartan
 * en `onBlock` (no cuesta nada, es una comparacion). Montarlo y desmontarlo en
 * cada clic haria que la primera palabra tras pulsar se perdiera mientras el
 * microfono arranca — justo lo que el pre-roll viene a evitar.
 */
async function attachCapture(source) {
  const mute = audioCtx.createGain();
  mute.gain.value = 0; // el grafo debe acabar en la salida, pero sin oirse

  try {
    await audioCtx.audioWorklet.addModule('capture-worklet.js');
    const node = new AudioWorkletNode(audioCtx, 'hermes-capture');
    node.port.onmessage = (e) => onBlock(e.data);
    source.connect(node);
    node.connect(mute).connect(audioCtx.destination);
    console.log('[bubble] captura via AudioWorklet');
    return;
  } catch (err) {
    console.warn(`[bubble] AudioWorklet no disponible (${err.message}); uso ScriptProcessor`);
  }

  const node = audioCtx.createScriptProcessor(1024, 1, 1);
  node.onaudioprocess = (e) => onBlock(new Float32Array(e.inputBuffer.getChannelData(0)));
  source.connect(node);
  node.connect(mute).connect(audioCtx.destination);
}

// ─── VAD, alimentado por cada bloque de ~21 ms ──────────────────────────

function onBlock(block) {
  // Fuera del modo verde no se hace NADA con el audio: ni se mide, ni se
  // guarda, ni se manda. Es la garantia de que en negro la app esta sorda.
  if (mode !== 'listening') {
    if (capturing) discardCapture();
    return;
  }

  // Mientras se procesa una frase o suena la respuesta, el microfono se ignora
  // Y se vacia el pre-roll: si no, la PROPIA voz de Hermes saliendo por los
  // parlantes quedaria grabada y se le prependeria a la frase siguiente.
  if (busy) {
    if (capturing) discardCapture();
    ring.reset();
    return;
  }

  const level = rms(block);
  reportAmbient(level);

  // Reloj de inactividad — ver IDLE_TIMEOUT_MS.
  if (!capturing && Date.now() - lastActivityAt > IDLE_TIMEOUT_MS) {
    console.log('[bubble] sin actividad; me apago solo');
    stopListening({ chime: false }); // sin acuse: si no esta atento, no sirve
    return;
  }

  const isSpeech = level > VAD_THRESHOLD;

  if (!capturing) {
    ring.write(block); // el pre-roll se alimenta SIEMPRE (en verde)
    if (isSpeech) {
      speechBlocks += 1;
      if (speechBlocks >= SPEECH_START_BLOCKS) startCapture();
    } else {
      speechBlocks = 0;
    }
    return;
  }

  utteranceBlocks.push(block);
  totalSampleCount += block.length;
  peakLevel = Math.max(peakLevel, level);

  if (isSpeech) {
    speechSampleCount += block.length;
    silenceStartedAt = null;
  } else if (silenceStartedAt === null) {
    silenceStartedAt = Date.now();
  }

  const silenceMs = silenceStartedAt ? Date.now() - silenceStartedAt : 0;
  const totalMs = (totalSampleCount / audioCtx.sampleRate) * 1000;
  if (silenceMs >= SILENCE_END_MS || totalMs >= MAX_UTTERANCE_MS) finishCapture();
}

function reportAmbient(level) {
  ambientPeak = Math.max(ambientPeak, level);
  if (Date.now() - ambientReportedAt < AMBIENT_REPORT_MS) return;
  console.log(
    `[bubble] nivel ambiente (pico ${AMBIENT_REPORT_MS / 1000}s): ${ambientPeak.toFixed(4)} ` +
      `(umbral ${VAD_THRESHOLD})`
  );
  ambientPeak = 0;
  ambientReportedAt = Date.now();
}

function startCapture() {
  capturing = true;
  speechBlocks = 0;
  silenceStartedAt = null;
  peakLevel = 0;
  // Aqui esta la gracia: la frase NO empieza ahora, empieza medio segundo
  // atras. El pre-roll rescata el arranque que el VAD tardo en reconocer.
  const preRoll = ring.readLast(preRollSamples);
  ring.reset();
  utteranceBlocks = [preRoll];
  speechSampleCount = 0;
  totalSampleCount = preRoll.length;
  paint();
}

function discardCapture() {
  capturing = false;
  utteranceBlocks = [];
  speechSampleCount = 0;
  totalSampleCount = 0;
  silenceStartedAt = null;
  speechBlocks = 0;
  paint();
}

function finishCapture() {
  // ⚠️ TODO lo que haga falta de las variables de captura se toma AHORA, antes
  // de `discardCapture()`, porque esa funcion las pone a cero. Leer una de
  // ellas despues fue justo el fallo que dejo la burbuja muda: se reservaba el
  // destino con `totalSampleCount` ya reseteado y petaba con RangeError. Las
  // duraciones se derivan de las muestras reales (`samples.length`), no de
  // contadores, para que ese desajuste no pueda volver.
  const blocks = utteranceBlocks;
  const speechSamples = speechSampleCount;
  const peak = peakLevel;
  discardCapture();

  // Las duraciones salen de los bloques que hay EN LA MANO, no de contadores
  // que otra funcion pueda haber reseteado.
  let totalSamples = 0;
  for (const b of blocks) totalSamples += b.length;
  const speechMs = (speechSamples / audioCtx.sampleRate) * 1000;
  const totalMs = (totalSamples / audioCtx.sampleRate) * 1000;

  if (speechMs < MIN_SPEECH_MS) return; // ruido/click, se descarta sin gastar API

  // Concatenar -> bajar a 16 kHz -> WAV. Todo local y sincrono; a estos
  // tamaños (unos pocos segundos) cuesta menos de un milisegundo. La conversion
  // vive en pcm.js para que la prueba end-to-end ejercite ESTE codigo y no una
  // imitacion — ver blocksToWav.
  const wav = blocksToWav(blocks, audioCtx.sampleRate, STT_SAMPLE_RATE);

  console.log(
    `[bubble] frase capturada: ${Math.round(totalMs)} ms (${Math.round(speechMs)} ms de voz), ` +
      `pico RMS ${peak.toFixed(3)}, ${(wav.byteLength / 1024).toFixed(0)} KB`
  );
  handleUtterance(wav);
}

// ─── procesar una frase ya capturada ────────────────────────────────────
//
// Funcion aparte (no enterrada dentro del VAD) a proposito: asi se puede
// invocar directo desde DevTools con un audio sintetico para probar todo el
// tramo posterior al microfono sin depender de hablarle de verdad.

async function handleUtterance(wav) {
  busy = 'processing';
  paint();

  let text = '';
  try {
    text = ((await window.hermes.transcribe(wav, 'audio/wav')) || '').trim();
  } catch (err) {
    console.error(`[bubble] transcribe fallo: ${err.message}`);
    busy = null;
    paint();
    return;
  }

  if (!text) {
    console.log('[bubble] Whisper no devolvio texto');
    busy = null;
    paint();
    return;
  }

  // El señor pudo apagar la escucha mientras se transcribia. Si lo hizo, la
  // orden NO se manda: apagar significa "deja de atenderme", no "atiende lo
  // ultimo y luego para".
  if (mode !== 'listening') {
    console.log(`[bubble] oi "${text}" pero ya no estoy escuchando; lo descarto`);
    busy = null;
    paint();
    return;
  }

  console.log(`[bubble] oi "${text}"`);
  lastActivityAt = Date.now();
  await sendCommand(text);
}

/**
 * Manda la orden y va reproduciendo la respuesta POR FRASES, en cuanto cada
 * una esta sintetizada (ver 'chat:send-spoken' en main.js). El señor empieza a
 * oir a Hermes mientras el resto de la respuesta todavia se esta escribiendo.
 */
async function sendCommand(text) {
  window.hermes.notifyUserMessage(text);

  busy = 'processing';
  paint();

  const session = player.begin();
  try {
    await window.hermes.sendMessageSpoken(text);
  } catch (err) {
    console.error(`[bubble] chat fallo: ${err.message}`);
    player.abort();
  }

  await session.done;
  lastActivityAt = Date.now(); // la respuesta cuenta como actividad
  busy = null;
  paint();
}

// ─── encender / apagar la escucha ───────────────────────────────────────

function startListening() {
  if (mode === 'offline') {
    console.warn('[bubble] no hay tunel: no puedo transcribir, asi que no me activo');
    return;
  }
  if (mode !== 'idle') return;

  lastActivityAt = Date.now();
  ring.reset(); // el pre-roll empieza limpio desde el clic
  setMode('listening');
  playChime('wake');
}

function stopListening({ chime = true } = {}) {
  if (mode !== 'listening') return;

  // Si habia una frase a medio grabar, se descarta: el señor pidio terminar la
  // escucha, no que se atienda lo ultimo que dijo.
  if (capturing) discardCapture();
  window.hermes.stopVoice(); // invalida los fragmentos que aun se sintetizaban
  player.abort();

  busy = null;
  setMode('idle'); // repinta, y de paso refleja el busy que acabamos de limpiar
  if (chime) playChime('sleep');
}

/**
 * Acuse pregrabado. Suena en el mismo instante en que se pide porque el audio
 * ya esta en memoria del proceso principal (ver chimes.js). Si por lo que sea
 * no llego a grabarse, se sintetiza al vuelo — mas lento, pero mejor que el
 * silencio.
 *
 * ⚠️ Marca `busy` mientras suena, o sea que el VAD esta ciego durante el acuse.
 * Es deliberado: si no, el microfono oye "Sí, señor." saliendo por los
 * parlantes, lo captura, lo transcribe y se lo manda al agente como una orden.
 * Confiar en la cancelacion de eco del navegador para evitarlo seria apostar —
 * y ya hay un precedente real de audio propio/ambiente acabando como comando
 * (ver el README). La contrapartida es que hay que esperar a que termine el
 * acuse para hablar, que es justamente para lo que sirve un acuse.
 */
async function playChime(name) {
  busy = 'speaking';
  paint();
  try {
    let chime = chimeCache[name];
    if (!chime) {
      chime = await window.hermes.getChime(name);
      if (chime && chime.audio) chimeCache[name] = chime; // solo se cachea lo grabado
    }

    if (chime && chime.audio) {
      await playBuffer(chime.audio, chime.mime);
    } else if (chime && chime.phrase) {
      console.warn(`[bubble] el acuse '${name}' no estaba grabado; lo sintetizo al vuelo`);
      const res = await window.hermes.synthesize(chime.phrase);
      await playBuffer(res.audio, res.mime);
    }
  } catch (err) {
    console.error(`[bubble] acuse '${name}' fallo: ${err.message}`);
  }
  busy = null;
  paint();
}

/** Reproduce un buffer suelto (los acuses). Las respuestas van por `player`. */
function playBuffer(buf, mime) {
  return new Promise((resolve) => {
    const url = URL.createObjectURL(new Blob([buf], { type: mime || 'audio/wav' }));
    const audio = new Audio(url);
    const done = () => {
      URL.revokeObjectURL(url);
      resolve();
    };
    audio.addEventListener('ended', done, { once: true });
    audio.addEventListener('error', done, { once: true });
    audio.play().catch(done);
  });
}

// ─── eventos del proceso principal ──────────────────────────────────────

window.hermes.onVoiceChunk((payload) => {
  if (busy === 'processing') {
    busy = 'speaking'; // ya suena la primera frase
    paint();
  }
  player.accept(payload);
});

window.hermes.onVoiceChunkEnd((payload) => player.end(payload));

window.hermes.onTunnelState(({ state }) => {
  tunnelUp = state === 'up';
  if (mode === 'error' || mode === 'starting') return;
  if (!tunnelUp) {
    // Se cayo el tunel a mitad: se corta la escucha, porque sin transcripcion
    // seguir en verde seria mentir.
    if (mode === 'listening') stopListening({ chime: false });
    setMode('offline');
  } else if (mode === 'offline') {
    setMode('idle');
  }
});

window.hermes.onChimesReady(({ names }) => {
  console.log(`[bubble] acuses listos: ${names.join(', ')}`);
});

// ─── controles ───────────────────────────────────────────────────────────

// El clic es el interruptor: negro → verde → negro. La ventana principal se
// abre por el menu de clic derecho ("Mostrar Hermes"), porque el clic
// izquierdo ya tiene dueño.
els.bubble.addEventListener('click', () => {
  if (mode === 'listening') stopListening();
  else startListening();
});

document.addEventListener('contextmenu', (e) => {
  e.preventDefault();
  window.hermes.openBubbleMenu();
});

init();

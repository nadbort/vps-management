'use strict';
/**
 * Respuestas pregrabadas de la burbuja ("Sí, señor." / "Es un placer, señor.").
 *
 * Se generan UNA VEZ con Kokoro y se guardan en disco; a partir de ahi suenan
 * desde memoria, sin red, sin GPU y sin sintesis. Motivos, en orden de peso:
 *
 *   1. Es la unica forma de que el acuse suene INSTANTANEO. Sintetizar "Sí,
 *      señor." en local ya es rapido (0.07 s medidos), pero el primer
 *      /synthesize de la sesion carga el modelo en la GPU y tarda ~30 s. Un
 *      acuse que llega 30 s tarde no es un acuse.
 *   2. Funciona aunque el sidecar este caido o aun arrancando — justo el rato
 *      en que el señor mas necesita saber si la app le oyo.
 *   3. La frase es fija: sintetizarla otra vez cada vez es trabajo repetido
 *      para un resultado identico byte a byte.
 *
 * El nombre del fichero lleva un hash de (frase + voz): cambiar el texto o la
 * voz en `PHRASES` regenera el audio solo, sin que haya que acordarse de
 * borrar nada a mano. Los ficheros viejos se limpian en cada arranque.
 */
const crypto = require('crypto');
const fs = require('fs');
const path = require('path');

// Lo que contesta la burbuja. `wake` confirma que esta escuchando; `sleep`
// cierra la conversacion. Deliberadamente cortas: son señales, no mensajes.
const PHRASES = {
  wake: 'Sí, señor.',
  sleep: 'Es un placer, señor.',
};

/**
 * No pasan por `normalizeForTts` a proposito: son texto plano escrito a mano,
 * sin markdown ni cifras, o sea que el normalizador no tendria nada que hacer.
 */
function chimeFile(dir, name, phrase, voice) {
  const hash = crypto.createHash('sha1').update(`${phrase}|${voice}`).digest('hex').slice(0, 10);
  return path.join(dir, `${name}-${hash}.wav`);
}

/** Borra WAVs de frases/voces anteriores para que la carpeta no crezca sin fin. */
function pruneStale(dir, keep) {
  let entries = [];
  try {
    entries = fs.readdirSync(dir);
  } catch {
    return;
  }
  const keepSet = new Set(keep.map((f) => path.basename(f)));
  for (const entry of entries) {
    if (!entry.endsWith('.wav') || keepSet.has(entry)) continue;
    try {
      fs.unlinkSync(path.join(dir, entry));
    } catch {
      /* si no se puede borrar, tampoco pasa nada: solo ocupa sitio */
    }
  }
}

/**
 * Lee del disco los acuses ya grabados. SIN red, SIN GPU, sincrono.
 *
 * ⚠️ Existe aparte de `ensureChimes` por un fallo real: al principio los acuses
 * solo se cargaban DESPUES de `kokoro.warmUp()`, que tarda ~18 s en cargar el
 * modelo. O sea que durante los primeros 18 s de vida de la app —justo cuando
 * es mas probable que el señor pulse la burbuja— no habia acuse en memoria y se
 * caia a sintetizar al vuelo, que a su vez se quedaba esperando esos mismos
 * 18 s. El acuse instantaneo, que era todo el objetivo, no ocurria nunca en el
 * unico momento en que hacia falta. Esto se llama en cuanto arranca la app.
 */
function loadCachedChimes({ dir, voice, phrases = PHRASES }) {
  const out = {};
  for (const [name, phrase] of Object.entries(phrases)) {
    try {
      out[name] = { audio: fs.readFileSync(chimeFile(dir, name, phrase, voice)), mime: 'audio/wav' };
    } catch {
      /* no estaba: lo grabara ensureChimes cuando Kokoro este listo */
    }
  }
  return out;
}

/**
 * Devuelve `{wake: {audio, mime}, sleep: {...}}`, generando lo que falte.
 *
 * NO lanza si Kokoro falla: devuelve solo lo que haya conseguido. La burbuja
 * ya sabe apañarse sin acuse (ver bubble.js), y dejar la app sin arrancar
 * porque no se pudo grabar un "Sí, señor." seria absurdo.
 */
async function ensureChimes({ dir, kokoro, phrases = PHRASES, log = () => {} }) {
  fs.mkdirSync(dir, { recursive: true });

  const out = loadCachedChimes({ dir, voice: kokoro.voice, phrases });
  const wanted = [];

  for (const [name, phrase] of Object.entries(phrases)) {
    wanted.push(chimeFile(dir, name, phrase, kokoro.voice));
    if (out[name]) continue;

    try {
      const t0 = Date.now();
      const wav = await kokoro.synthesize(phrase, { timeoutMs: 180000 });
      fs.writeFileSync(chimeFile(dir, name, phrase, kokoro.voice), wav);
      out[name] = { audio: wav, mime: 'audio/wav' };
      log(`[chimes] '${name}' grabado con Kokoro en ${((Date.now() - t0) / 1000).toFixed(1)}s: "${phrase}"`);
    } catch (err) {
      log(`[chimes] no se pudo grabar '${name}': ${err.message}`);
    }
  }

  pruneStale(dir, wanted);
  return out;
}

module.exports = { ensureChimes, loadCachedChimes, chimeFile, PHRASES };

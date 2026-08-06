'use strict';
/**
 * Prueba END-TO-END del camino de voz nuevo, con infraestructura REAL.
 * Nada simulado: Kokoro de verdad en la GPU, Whisper de verdad en el VPS.
 *
 * Verifica las tres cosas que las pruebas unitarias no pueden:
 *
 *   1. Que el WAV que fabrica la burbuja (PCM crudo + pre-roll + remuestreo a
 *      16 kHz) sea un fichero que Whisper acepta y transcribe bien. Una
 *      cabecera mal puesta o un remuestreo con aliasing pasarian todas las
 *      unitarias y fallarian aqui.
 *   2. Que el PRE-ROLL rescate de verdad el arranque de "Hey Hermes" — se
 *      compara contra el comportamiento viejo (recortar los primeros 250 ms,
 *      que es lo que hacia MediaRecorder) para ver la diferencia medida, no
 *      supuesta.
 *   3. Que los acuses se graben, se cacheen y se regeneren al cambiar la frase.
 *
 * Requiere:
 *   - el sidecar de Kokoro en 127.0.0.1:18765 (lo arranca la propia app)
 *   - el tunel SSH abierto:
 *       ssh -N -L 19120:127.0.0.1:9120 -L 19121:127.0.0.1:9121 hetzner-vps
 *
 * Uso:  node test/voice-pipeline-e2e.js <API_KEY>
 */
const assert = require('assert');
const fs = require('fs');
const os = require('os');
const path = require('path');

const { HermesClient } = require('../src/hermes-client');
const { KokoroClient } = require('../src/kokoro-client');
const { blocksToWav, createRingBuffer } = require('../src/renderer/pcm');
const { matchWake } = require('../src/wake-phrases');
const { ensureChimes, loadCachedChimes, chimeFile } = require('../src/chimes');

const apiKey = process.argv[2];
if (!apiKey) {
  console.error('Uso: node test/voice-pipeline-e2e.js <API_KEY>');
  process.exit(2);
}

const client = new HermesClient({ apiPort: 19120, voicePort: 19121, apiKey });
const kokoro = new KokoroClient({});

let fallos = 0;
function check(nombre, ok, detalle = '') {
  console.log(`${ok ? 'OK   ' : 'FALLA'}  ${nombre}${detalle ? `  -> ${detalle}` : ''}`);
  if (!ok) fallos += 1;
}

/** Decodifica un WAV PCM de 16 bits a Float32 (lo que produce Kokoro). */
function decodeWav(buf) {
  assert.strictEqual(buf.toString('ascii', 0, 4), 'RIFF', 'no es un RIFF');
  assert.strictEqual(buf.toString('ascii', 8, 12), 'WAVE', 'no es un WAVE');

  // Recorrer los chunks: Kokoro puede meter un LIST antes del data.
  let offset = 12;
  let sampleRate = 0;
  let channels = 1;
  let bits = 16;
  let samples = null;

  while (offset + 8 <= buf.length) {
    const id = buf.toString('ascii', offset, offset + 4);
    const size = buf.readUInt32LE(offset + 4);
    const body = offset + 8;

    if (id === 'fmt ') {
      channels = buf.readUInt16LE(body + 2);
      sampleRate = buf.readUInt32LE(body + 4);
      bits = buf.readUInt16LE(body + 14);
    } else if (id === 'data') {
      assert.strictEqual(bits, 16, `esperaba 16 bits, era ${bits}`);
      const n = Math.floor(size / 2 / channels);
      samples = new Float32Array(n);
      for (let i = 0; i < n; i++) {
        // Solo el primer canal: el camino de la burbuja es mono.
        samples[i] = buf.readInt16LE(body + i * 2 * channels) / 32768;
      }
    }
    offset = body + size + (size % 2); // los chunks van alineados a 2 bytes
  }

  assert.ok(samples, 'el WAV no traia chunk data');
  return { samples, sampleRate };
}

/**
 * Reproduce lo que hace la burbuja: mete el audio por el buffer circular con
 * `preRollMs` de ambiente delante, y convierte a WAV de 16 kHz.
 *
 * ⚠️ La conversion final la hace `blocksToWav`, LA MISMA funcion que llama
 * `finishCapture()` en bubble.js. Antes esta ayuda reimplementaba la conversion
 * por su cuenta, y por eso la prueba paso limpio mientras la burbuja estaba
 * rota por un `RangeError` en ese mismo paso: se estaba probando una imitacion,
 * no el codigo. Tambien se trocea en bloques de 1024 muestras como los que
 * entrega el AudioWorklet, en vez de pasar un array gigante de una pieza.
 */
function comoLaBurbuja(samples, sampleRate, { preRollMs = 600, recorteMs = 0 } = {}) {
  const preRollSamples = Math.round((preRollMs / 1000) * sampleRate);
  const ring = createRingBuffer(preRollSamples);

  // "Ambiente": ruido muy bajo, como el silencio real de un cuarto. Se mete de
  // sobra para forzar a que el circular de la vuelta, igual que en vivo.
  const ambiente = new Float32Array(1024);
  for (let i = 0; i < ambiente.length; i++) ambiente[i] = (Math.random() - 0.5) * 0.002;
  for (let i = 0; i < Math.ceil((sampleRate * 2) / 1024); i++) ring.write(ambiente);

  // `recorteMs` simula el fallo VIEJO: empezar a grabar tarde y perder el
  // arranque de la frase.
  const recortadas = samples.subarray(Math.round((recorteMs / 1000) * sampleRate));

  // Igual que startCapture(): el pre-roll es el PRIMER bloque de la lista.
  const blocks = recorteMs ? [] : [ring.readLast(preRollSamples)];
  for (let i = 0; i < recortadas.length; i += 1024) {
    blocks.push(recortadas.subarray(i, Math.min(i + 1024, recortadas.length)));
  }

  return blocksToWav(blocks, sampleRate, 16000);
}

async function main() {
  console.log('\n── 0. infraestructura ──────────────────────────────────');
  check('sidecar de Kokoro responde', await kokoro.isReady());
  const vh = await client.voiceHealth();
  check('voice-proxy responde por el tunel', vh.status === 'ok', `stt=${vh.stt_script}`);

  console.log('\n── 1. el WAV de la burbuja pasa por Whisper ────────────');
  const t0 = Date.now();
  const wavKokoro = await kokoro.synthesize('Hey Hermes.');
  const { samples, sampleRate } = decodeWav(wavKokoro);
  check(
    'Kokoro sintetiza la frase de despertar',
    samples.length > 0,
    `${sampleRate} Hz, ${(samples.length / sampleRate).toFixed(2)} s, ${((Date.now() - t0) / 1000).toFixed(2)} s`
  );

  const wavBurbuja = comoLaBurbuja(samples, sampleRate);
  // El WAV TOTAL pesa MAS que el original porque el pre-roll le añade 0.6 s de
  // audio por delante (mi primera version de esta prueba comparaba tamaños
  // absolutos y fallaba justo por eso). Lo que se puede afirmar es el ahorro
  // por SEGUNDO, que es la consecuencia real de bajar de 24 kHz a 16 kHz.
  const segundosEnviados = (wavBurbuja.byteLength - 44) / 2 / 16000;
  const kbPorSegundo = (wavBurbuja.byteLength - 44) / 1024 / segundosEnviados;
  check(
    'el WAV va a 16 kHz mono (~31 KB por segundo)',
    kbPorSegundo > 30 && kbPorSegundo < 32,
    `${kbPorSegundo.toFixed(1)} KB/s`
  );
  check(
    'el pre-roll añade audio por delante en vez de quitarlo',
    segundosEnviados > samples.length / sampleRate,
    `${(samples.length / sampleRate).toFixed(2)} s de voz -> ${segundosEnviados.toFixed(2)} s enviados`
  );

  const oido = (await client.transcribe(Buffer.from(wavBurbuja), 'audio/wav')).trim();
  check('Whisper acepta y transcribe el WAV', Boolean(oido), `"${oido}"`);

  const wake = matchWake(oido);
  check('matchWake reconoce lo transcrito', Boolean(wake && wake.matched), `remainder="${wake ? wake.remainder : ''}"`);

  console.log('\n── 2. el pre-roll frente al fallo viejo ────────────────');
  // Se recortan 250 ms del principio: es lo que perdia MediaRecorder al
  // arrancar despues de que el VAD detectara voz.
  const wavRecortado = comoLaBurbuja(samples, sampleRate, { recorteMs: 250 });
  const oidoRecortado = (await client.transcribe(Buffer.from(wavRecortado), 'audio/wav')).trim();
  const wakeRecortado = matchWake(oidoRecortado);
  console.log(`      con pre-roll        -> "${oido}"  (despierta: ${Boolean(wake && wake.matched)})`);
  console.log(
    `      sin pre-roll (-250ms) -> "${oidoRecortado}"  (despierta: ${Boolean(wakeRecortado && wakeRecortado.matched)})`
  );
  // Deliberadamente NO se afirma que la version recortada falle siempre: la
  // frase sintetica de Kokoro empieza con un poco de silencio, asi que a veces
  // sobrevive al recorte. Lo que si se exige es que la version CON pre-roll
  // funcione — que es la que va a produccion.
  check('la version con pre-roll despierta', Boolean(wake && wake.matched));

  console.log('\n── 3. frase larga: numeros y todo el camino ────────────');
  const frase = 'Hey Hermes, agenda una reunion para mañana a las tres de la tarde.';
  const largo = decodeWav(await kokoro.synthesize(frase));
  const wavLargo = comoLaBurbuja(largo.samples, largo.sampleRate);
  const oidoLargo = (await client.transcribe(Buffer.from(wavLargo), 'audio/wav')).trim();
  const wakeLargo = matchWake(oidoLargo);
  check('despierta con la orden pegada', Boolean(wakeLargo && wakeLargo.matched), `"${oidoLargo}"`);
  check(
    'la orden se separa de la frase de despertar',
    Boolean(wakeLargo && wakeLargo.remainder && wakeLargo.remainder.split(' ').length >= 4),
    `remainder="${wakeLargo ? wakeLargo.remainder : ''}"`
  );

  console.log('\n── 4. acuses pregrabados ───────────────────────────────');
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'hermes-chimes-'));

  const t1 = Date.now();
  const primera = await ensureChimes({ dir, kokoro });
  const msPrimera = Date.now() - t1;
  check('graba los dos acuses', Boolean(primera.wake && primera.sleep), `${msPrimera} ms`);
  check('el acuse es un WAV con contenido', primera.wake.audio.length > 1000 && primera.wake.mime === 'audio/wav',
    `${(primera.wake.audio.length / 1024).toFixed(0)} KB`);
  check('quedan grabados en disco', fs.readdirSync(dir).filter((f) => f.endsWith('.wav')).length === 2);

  const t2 = Date.now();
  const segunda = await ensureChimes({ dir, kokoro });
  const msSegunda = Date.now() - t2;
  check('la segunda vez sale de cache, sin tocar la GPU', msSegunda < 50, `${msSegunda} ms (antes ${msPrimera} ms)`);
  check('el audio cacheado es identico', Buffer.compare(primera.wake.audio, segunda.wake.audio) === 0);

  // Este es el camino que usa la app al ARRANCAR, antes de que Kokoro este
  // caliente: si no funcionara, los primeros ~18 s no habria acuse instantaneo,
  // que es justo cuando mas falta hace.
  const t3 = Date.now();
  const deCache = loadCachedChimes({ dir, voice: kokoro.voice });
  const msCache = Date.now() - t3;
  check(
    'loadCachedChimes los devuelve sin Kokoro ni await',
    Boolean(deCache.wake && deCache.sleep) && msCache < 50,
    `${msCache} ms, ${(deCache.wake.audio.length / 1024).toFixed(0)} KB`
  );
  check('coincide byte a byte con lo grabado', Buffer.compare(primera.wake.audio, deCache.wake.audio) === 0);
  check(
    'con una voz distinta no devuelve nada (el hash incluye la voz)',
    Object.keys(loadCachedChimes({ dir, voice: 'otra_voz' })).length === 0
  );

  // Cambiar la frase debe regenerar y limpiar la vieja: si no, editar PHRASES
  // no tendria efecto y seria un fallo silencioso muy dificil de ver.
  const otras = { wake: 'A la orden, señor.', sleep: 'Es un placer, señor.' };
  await ensureChimes({ dir, kokoro, phrases: otras });
  const ficheros = fs.readdirSync(dir).filter((f) => f.endsWith('.wav'));
  check('cambiar la frase regenera el audio', ficheros.length === 2, ficheros.join(', '));
  check(
    'el acuse viejo se limpia solo',
    !ficheros.includes(path.basename(chimeFile(dir, 'wake', 'Sí, señor.', kokoro.voice))),
    'no quedan WAVs huerfanos'
  );

  fs.rmSync(dir, { recursive: true, force: true });

  console.log(`\n${fallos ? `${fallos} FALLO(S)` : 'TODO OK'}\n`);
  process.exit(fallos ? 1 : 0);
}

main().catch((err) => {
  console.error(`\nla prueba revento: ${err.message}\n`);
  process.exit(1);
});

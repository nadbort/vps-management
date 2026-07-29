'use strict';
/**
 * Prueba end-to-end del TTS local: texto crudo del agente → normalizacion →
 * Kokoro → WAV → Whisper (por el tunel) → texto transcrito.
 *
 * Es la unica forma de comprobar de verdad QUE SE ESCUCHA, no solo que la
 * llamada devolvio 200. Si Kokoro deletreara "siete mil" como "siete punto
 * cero cero cero", la transcripcion lo delataria.
 *
 * Requiere:
 *   - el sidecar local corriendo (python local-ai-server/server.py)
 *   - el tunel SSH abierto, para el STT del VPS
 *
 * Uso: node test/kokoro-e2e.js <API_KEY>
 */
const fs = require('fs');
const path = require('path');
const os = require('os');

const { KokoroClient } = require('../src/kokoro-client');
const { HermesClient } = require('../src/hermes-client');
const { normalizeForTts } = require('../src/tts-text');

const apiKey = process.argv[2];
if (!apiKey) {
  console.error('Uso: node test/kokoro-e2e.js <API_KEY>');
  process.exit(2);
}

const kokoro = new KokoroClient();
const hermes = new HermesClient({ apiPort: 19120, voicePort: 19121, apiKey });

// Respuesta tipica del agente: encabezado, negritas, tabla, cifras, simbolos.
const RESPUESTA_CRUDA = `## Resumen de hoy

Señor, tiene **3 tareas** pendientes:

| Prioridad | Tarea |
|---|---|
| Alta | Crear el header de IOA |
| Media | Preparar la presentación |

El presupuesto es de $7.000.000, un 12.5% más que el mes pasado.
La reunión es a las 14:30 ✅ — ver [detalles](https://ejemplo.com).`;

let fallos = 0;
function check(nombre, ok, detalle = '') {
  console.log(`${ok ? 'OK   ' : 'FALLA'}  ${nombre}${detalle ? `  -> ${detalle}` : ''}`);
  if (!ok) fallos++;
}

async function main() {
  console.log('=== 1. Normalizacion ===');
  const hablado = normalizeForTts(RESPUESTA_CRUDA);
  console.log(`\nTEXTO QUE RECIBE EL TTS:\n${hablado}\n`);
  check('sin digitos', !/[0-9]/.test(hablado));
  check('sin markdown ni tuberias', !/[|*#`[\]]/.test(hablado));
  check('solo comas y puntos', !/[;:!?¿¡()]/.test(hablado));

  console.log('=== 2. Kokoro local ===');
  const listo = await kokoro.isReady();
  check('sidecar disponible', listo);
  if (!listo) {
    console.log('\nEl sidecar no responde. Arrancalo con:');
    console.log('  cd C:\\soniox-translation-demo\\desktop-app-local-ai\\local-ai-server');
    console.log('  python server.py');
    process.exit(1);
  }

  // Precalentado, para medir la latencia real (no la carga del modelo).
  await kokoro.warmUp();

  const t0 = Date.now();
  const wav = await kokoro.synthesize(hablado);
  const secs = (Date.now() - t0) / 1000;
  check('sintetiza', wav.length > 10000, `${wav.length} bytes en ${secs.toFixed(2)}s`);
  check('es un WAV', wav.slice(0, 4).toString('ascii') === 'RIFF');

  const dur = (wav.length - 44) / (24000 * 2);
  console.log(`      audio: ${dur.toFixed(1)}s  |  ${(dur / secs).toFixed(0)}x tiempo real`);

  const wavPath = path.join(os.tmpdir(), 'hermes-kokoro-e2e.wav');
  fs.writeFileSync(wavPath, wav);

  console.log('\n=== 3. Whisper transcribe lo que Kokoro dijo ===');
  const transcrito = await hermes.transcribe(wav, 'audio/wav');
  console.log(`\nLO QUE SE ESCUCHO:\n${transcrito}\n`);

  // ⚠️ OJO CON LO QUE SE PUEDE AFIRMAR AQUI.
  // Whisper NORMALIZA los numeros al transcribir: si oye "siete millones"
  // escribe "7 millones", y si oye "doce punto cinco por ciento" escribe
  // "12.5%". Por eso NO se puede usar su salida para comprobar que Kokoro
  // pronuncio palabras y no cifras — el transcriptor las vuelve a convertir.
  // Lo que si se verifica es que el VALOR llego intacto: si Kokoro hubiera
  // leido mal "7.000.000", Whisper no habria podido reconstruir "7 millones".
  const t = transcrito.toLowerCase();
  check('dice "tres tareas"', /tres tareas|3 tareas/.test(t));
  check('el valor de los millones llega intacto', /(7|siete) millones/.test(t));
  check('el porcentaje llega intacto', /(12[.,]5\s*%|doce punto cinco por ciento)/.test(t));
  check('la hora llega intacta', /(14[.:,]30|catorce treinta)/.test(t));
  // Esta es la comprobacion que SI prueba el punto: el texto que entra al TTS.
  check('el texto sintetizado no tenia ni un digito', !/[0-9]/.test(hablado));

  console.log(`\n${fallos === 0 ? 'TODO OK' : `${fallos} FALLO(S)`}`);
  console.log(`(WAV guardado en ${wavPath} por si quiere escucharlo)`);
  process.exit(fallos === 0 ? 0 : 1);
}

main().catch((err) => {
  console.error('\nERROR:', err.message);
  process.exit(1);
});

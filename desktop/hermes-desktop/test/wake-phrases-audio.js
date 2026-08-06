'use strict';
/**
 * Verificacion de punta a punta con audio REAL, no con texto adivinado:
 * Kokoro sintetiza la frase, el mismo Whisper que usa la app la transcribe,
 * y se comprueba que el reconocedor de wake-phrases.js acierta sobre lo que
 * Whisper realmente entendio (que puede diferir del texto original).
 *
 * Requiere el tunel SSH abierto (Hermes API + voice-proxy) y el sidecar de
 * Kokoro corriendo — ver README § "Prueba end-to-end sin abrir la interfaz".
 *
 * Uso: node test/wake-phrases-audio.js <API_KEY>
 *
 * ⚠️ Esto NO prueba el VAD (deteccion de habla/silencio sobre un microfono en
 * vivo) — eso solo se puede validar hablandole de verdad al microfono, cosa
 * que el señor tiene que hacer el mismo. Esto prueba el tramo que SI se puede
 * automatizar: que la frase, una vez transcrita, se reconoce bien.
 */
const { KokoroClient } = require('../src/kokoro-client');
const { HermesClient } = require('../src/hermes-client');
const { matchWake, matchSleep } = require('../src/wake-phrases');

const apiKey = process.argv[2];
if (!apiKey) {
  console.error('Uso: node test/wake-phrases-audio.js <API_KEY>');
  process.exit(2);
}

const kokoro = new KokoroClient();
const hermes = new HermesClient({ apiPort: 19120, voicePort: 19121, apiKey });

let fallos = 0;
function check(nombre, cond, detalle = '') {
  console.log(`${cond ? 'OK   ' : 'FALLA'}  ${nombre}${detalle ? `  -> ${detalle}` : ''}`);
  if (!cond) fallos++;
}

async function speakAndTranscribe(phrase) {
  const wav = await kokoro.synthesize(phrase);
  const text = await hermes.transcribe(wav, 'audio/wav');
  return text;
}

async function main() {
  console.log('=== 1. "Hey Hermes." (solo la frase de despertar) ===');
  const t1 = await speakAndTranscribe('Hey Hermes.');
  console.log(`  Kokoro dijo "Hey Hermes.", Whisper transcribio: "${t1}"`);
  const w1 = matchWake(t1);
  check('el matcher detecta el despertar', Boolean(w1 && w1.matched), JSON.stringify(w1));

  console.log('\n=== 2. "Hey Hermes, ¿qué hora es?" (despierta + comando pegado) ===');
  const t2 = await speakAndTranscribe('Hey Hermes, ¿qué hora es?');
  console.log(`  Whisper transcribio: "${t2}"`);
  const w2 = matchWake(t2);
  check('detecta el despertar', Boolean(w2 && w2.matched));
  // OJO: NO se comprueba que el remainder contenga literalmente "hora" — eso
  // depende de que Kokoro pronuncie bien esa palabra y Whisper la oiga bien,
  // algo ajeno al reconocedor de wake-phrases (de hecho, en una pasada real
  // "hora" salio transcrita "dora"; ver el comentario de WAKE_PREFIXES sobre
  // la variabilidad del STT). Lo que SI le compete al matcher es partir bien
  // la frase: que sobreviva un remainder no vacio con mas de una palabra.
  check(
    'separa un comando no trivial del resto de la frase',
    Boolean(w2 && w2.remainder && w2.remainder.split(' ').length >= 2),
    w2 && w2.remainder
  );

  console.log('\n=== 3. "Gracias Hermes." (frase de cierre) ===');
  const t3 = await speakAndTranscribe('Gracias Hermes.');
  console.log(`  Whisper transcribio: "${t3}"`);
  check('el matcher detecta el cierre', matchSleep(t3));

  console.log('\n=== 4. Control negativo: una frase normal no debe activar nada ===');
  const t4 = await speakAndTranscribe('Voy a preparar un café.');
  console.log(`  Whisper transcribio: "${t4}"`);
  const w4 = matchWake(t4);
  check('NO despierta con una frase cualquiera', !(w4 && w4.matched));
  check('NO cierra con una frase cualquiera', !matchSleep(t4));

  console.log(`\n${fallos === 0 ? 'TODO OK' : `${fallos} FALLO(S)`}`);
  console.log(
    '\n(Recordatorio: esto valida STT + reconocedor con audio real. La deteccion' +
      ' de voz en vivo sobre el microfono — VAD — solo se prueba hablando de verdad.)'
  );
  process.exit(fallos === 0 ? 0 : 1);
}

main().catch((err) => {
  console.error('\nERROR:', err.message);
  process.exit(1);
});

'use strict';
/**
 * Prueba end-to-end contra el VPS real, sin abrir la interfaz.
 *
 * Requiere que el tunel SSH este levantado:
 *   ssh -N -L 19120:127.0.0.1:9120 -L 19121:127.0.0.1:9121 hetzner-vps
 *
 * Uso:  node test/smoke.js <API_KEY>
 */
const { HermesClient } = require('../src/hermes-client');

const apiKey = process.argv[2];
if (!apiKey) {
  console.error('Uso: node test/smoke.js <API_KEY>');
  process.exit(2);
}

const client = new HermesClient({ apiPort: 19120, voicePort: 19121, apiKey });

let failures = 0;
function check(name, ok, detail = '') {
  console.log(`${ok ? 'OK  ' : 'FALLA'}  ${name}${detail ? `  -> ${detail}` : ''}`);
  if (!ok) failures++;
}

async function main() {
  // 1. Salud de ambos servicios a traves del tunel.
  const h = await client.health();
  check('Hermes /health', h.status === 'ok', `v${h.version}`);

  const vh = await client.voiceHealth();
  check('voice-proxy /health', vh.status === 'ok' && vh.tts_script_present && vh.stt_script_present,
    `tts=${vh.tts_script} voz=${vh.voice}`);
  // El TTS principal de la app es Kokoro local (ver test/kokoro-e2e.js).
  // Esto solo verifica el RESPALDO del VPS, que se usa si el sidecar no corre.
  check('respaldo de TTS en el VPS intacto (= el de Telegram)',
    vh.tts_script === 'grok_tts.py' && vh.voice === 'leo');

  // 2. Sesion + chat con streaming.
  const session = await client.createSession('smoke-test');
  check('crear sesion', Boolean(session.id), session.id);

  let deltas = 0;
  const tools = [];
  const reply = await client.streamChat(
    session.id,
    'Responde solo con la palabra: listo',
    { onDelta: () => deltas++, onTool: (t) => tools.push(t) }
  );
  check('chat con streaming', deltas > 0 && reply.length > 0, `${deltas} deltas, "${reply.trim().slice(0, 60)}"`);

  // 3. Las herramientas reales (gbrain) siguen disponibles por esta via.
  const tasks = await client.streamChat(
    session.id,
    'Usa gbrain: lista las paginas con type=task y dame solo sus titulos, uno por linea.',
    { onTool: (t) => tools.push(t) }
  );
  check('gbrain accesible desde la app', /IOA|Rappi|jab/i.test(tasks),
    tasks.replace(/\s+/g, ' ').slice(0, 90));

  // 4. Voz: TTS -> STT (round-trip) con los scripts de Telegram.
  const audio = await client.synthesize('Buenas tardes senor, la aplicacion de escritorio ya funciona.');
  check('TTS devuelve audio', audio.length > 5000, `${audio.length} bytes`);
  check('el audio es MP3 valido', audio[0] === 0x49 || audio[0] === 0xff,
    `primeros bytes: ${audio.slice(0, 3).toString('hex')}`);

  const text = await client.transcribe(audio, 'audio/mpeg');
  check('STT transcribe el audio', /escritorio|aplicaci/i.test(text), text.slice(0, 90));

  console.log(`\n${failures === 0 ? 'TODO OK' : `${failures} FALLO(S)`}`);
  process.exit(failures === 0 ? 0 : 1);
}

main().catch((err) => {
  console.error('\nERROR NO CONTROLADO:', err.message);
  process.exit(1);
});

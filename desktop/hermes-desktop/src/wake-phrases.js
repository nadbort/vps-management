'use strict';
/**
 * ⚠️ ESTE MODULO YA NO ESTA CONECTADO A LA APP (2026-07-29).
 *
 * La escucha se activa PULSANDO la burbuja, no diciendo "Hey Hermes" (ver
 * src/renderer/bubble.js). El clic resolvio de raiz el problema que hacia caro
 * y molesto el modo por voz: para oir la frase de despertar habia que
 * transcribir cada ruido del cuarto, con costo real y mandando a la nube audio
 * que nadie habia pedido enviar.
 *
 * Se conserva —con sus pruebas, que siguen pasando— porque volver a
 * enchufarlo es un cambio de pocas lineas si el señor quiere el manos libres
 * ADEMAS del clic: reexponer `matchWake`/`matchSleep` en preload.js y
 * consultarlos en `handleUtterance`. Si se decide que no se quiere, este
 * archivo y test/wake-phrases*.js se pueden borrar enteros sin tocar nada mas.
 *
 * ── Lo que hace ────────────────────────────────────────────────────────────
 *
 * Deteccion de "Hey Hermes" (despertar) y "Gracias Hermes" (dormir) sobre
 * texto YA transcrito por Whisper — no es un motor de wake-word de verdad.
 *
 * Por que no es un motor de wake-word: eso exigiria un modelo de deteccion de
 * palabra clave 100% local (tipo Porcupine u openWakeWord) entrenado
 * especificamente para "Hey Hermes"/"Gracias Hermes" — ninguno trae esas
 * frases de fabrica, y entrenar una a medida (o crear una cuenta en
 * Picovoice y generarla en su consola web) es un paso que solo puede dar el
 * señor, no yo desde aqui. Mientras tanto, esto reutiliza lo que YA existe
 * (el mismo STT de Telegram/push-to-talk) para reconocer la frase dentro del
 * texto transcrito — funciona, pero tiene un costo real: cada frase que el
 * VAD detecte en reposo se manda a transcribir (ver bubble.js § STANDBY_MAX_
 * CANDIDATE_MS para el limite que se puso a ese gasto).
 *
 * Sin dependencias de Electron: se prueba con Node puro
 * (test/wake-phrases.test.js, y de punta a punta con audio real sintetizado
 * por Kokoro en test/wake-phrases-audio.js).
 */

function stripAccents(s) {
  // Rango Unicode U+0300-U+036F: "marcas combinantes" (los acentos que NFD
  // separa de la letra base). Escrito como \u#### a proposito: los mismos
  // caracteres puestos literales en el archivo son invisibles/ilegibles.
  return s.normalize('NFD').replace(/[\u0300-\u036f]/g, '');
}

/** minusculas, sin acentos, sin puntuacion, espacios colapsados. */
function normalize(text) {
  return stripAccents(String(text || '').toLowerCase())
    .replace(/[^a-z0-9\s]/g, ' ')
    .replace(/\s+/g, ' ')
    .trim();
}

// Variantes de como Whisper puede transcribir "hey"/"oye" antes de "Hermes".
// "hay"/"ay" NO son ocurrencias raras: probado con audio real (Kokoro habla,
// Whisper transcribe — ver test/wake-phrases-audio.js), la MISMA frase "Hey
// Hermes" salio transcrita como "¡Hay Hermes!" en una pasada y "¡Ay Hermes!"
// en otra — Whisper oye el "hey" ingles como palabras espanolas distintas
// segun la pasada. Confirma que esto es probabilistico de verdad, no un caso
// raro aislado; hay que tolerar variacion, no adivinar una unica grafia.
// "e" tampoco es teorica: con la frase larga "Hey Hermes, agenda una reunion
// para mañana a las tres de la tarde", Whisper devolvio literalmente "E. Hermes
// agenda una reunion..." y la deteccion fallaba en silencio. Cada entrada nueva
// de esta lista sale de una transcripcion REAL observada, no de imaginar como
// podria sonar; "he"/"ei"/"hei"/"hi"/"ai" se añaden como vecinos foneticos
// inmediatos de las ya confirmadas.
//
// El criterio para admitir una variante es que NO sea una palabra que alguien
// diria de forma natural justo antes de mencionar a Hermes: por eso entran
// estas y NO entran "a", "y", "de" o "con" ("voy a preguntarle a Hermes algo"
// no debe despertarlo). Se prefiere fallar por no despertar —el señor repite la
// frase— antes que por despertar solo: un falso positivo gasta API de verdad y
// puede mandarle basura al agente.
const WAKE_PREFIXES = new Set([
  'hey', 'hay', 'ay', 'ai', 'ey', 'eh', 'e', 'he', 'ei', 'hei', 'hi', 'jey', 'oye', 'ok', 'okey', 'oki',
]);

// Variantes de como Whisper puede transcribir "Hermes" (a veces se come la
// hache, o la oye como "z" final).
const HERMES_VARIANTS = new Set(['hermes', 'hermez', 'ermes', 'jermes', 'ermez']);

/**
 * ¿Esta frase despierta a Hermes?
 *
 * Se exige un prefijo tipo "hey"/"oye" pegado a "Hermes", SALVO que "Hermes"
 * sea la primera palabra de una frase corta (<=5 palabras) — cubre a quien
 * dice solo "Hermes" a secas. Fuera de eso, mencionar "Hermes" a mitad de una
 * frase ("voy a preguntarle a Hermes algo") NO despierta — de lo contrario
 * cualquier conversacion que nombre a Hermes lo activaria por accidente.
 *
 * @returns {{matched:true, remainder:string}|null} `remainder` es lo que
 *   sigue despues de la frase de despertar — si el señor dijo "Hey Hermes,
 *   ¿qué hora es?" de un tiron, `remainder` es "que hora es" y se manda
 *   directo como el primer comando, sin esperar una frase aparte.
 */
function matchWake(rawText) {
  const norm = normalize(rawText);
  if (!norm) return null;
  const words = norm.split(' ');

  for (let i = 0; i < Math.min(words.length, 4); i++) {
    if (!HERMES_VARIANTS.has(words[i])) continue;
    const prev = i > 0 ? words[i - 1] : null;
    const hasPrefix = prev !== null && WAKE_PREFIXES.has(prev);
    const bareHermes = i === 0 && words.length <= 5;
    if (hasPrefix || bareHermes) {
      const remainder = words.slice(i + 1).join(' ').trim();
      return { matched: true, remainder };
    }
  }
  return null;
}

/**
 * ¿Esta frase apaga la escucha activa?
 *
 * "gracias" y una variante de "Hermes" a menos de 4 palabras de distancia,
 * en cualquier orden ("Gracias Hermes" o "Hermes, muchas gracias").
 */
function matchSleep(rawText) {
  const norm = normalize(rawText);
  if (!norm) return false;
  const words = norm.split(' ');
  const idxGracias = words.indexOf('gracias');
  if (idxGracias === -1) return false;

  const from = Math.max(0, idxGracias - 4);
  const to = Math.min(words.length - 1, idxGracias + 4);
  for (let i = from; i <= to; i++) {
    if (HERMES_VARIANTS.has(words[i])) return true;
  }
  return false;
}

module.exports = { normalize, matchWake, matchSleep, WAKE_PREFIXES, HERMES_VARIANTS };

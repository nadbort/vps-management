'use strict';
/**
 * Trocea la respuesta del agente MIENTRAS llega, para poder empezar a hablar
 * antes de que termine de escribirse.
 *
 * El porque: el camino viejo era estrictamente secuencial —
 *
 *   agente piensa y escribe TODO  ->  Kokoro sintetiza TODO  ->  suena
 *
 * asi que el señor esperaba la SUMA de las dos esperas. Con una respuesta de
 * 600 caracteres eso son ~6 s de agente + ~1.2 s de sintesis: 7 s de silencio
 * antes de la primera palabra. Troceando por frases:
 *
 *   agente escribe la 1a frase -> se sintetiza -> suena
 *                                 (y mientras suena, se sintetiza la 2a)
 *
 * y la espera pasa a ser solo la de la PRIMERA frase (~1 s + ~0.3 s). El resto
 * se solapa con la reproduccion y deja de contar. Es la unica optimizacion que
 * ataca el termino dominante: cambiar de proveedor de TTS no toca la espera
 * del agente, que es la mitad grande del problema.
 *
 * Dos reglas que no son negociables, y son la razon de que esto no sea un
 * `split('.')`:
 *
 *   1. NUNCA partir dentro de un bloque de codigo o de una tabla markdown.
 *      `normalizeForTts` convierte tablas enteras a frases ("Fila 1: columna
 *      tal es cual") — si le llega media tabla, la mitad se lee como basura de
 *      pipes. Por eso un corte se descarta si toca una linea de tabla.
 *   2. En streaming, un punto al FINAL del buffer no es fin de frase: puede ser
 *      el "3." de un "3.5" cuyo "5" aun no ha llegado. Solo cuenta como corte
 *      si detras hay un espacio de verdad (salvo al cerrar el flujo, ver
 *      `flush`).
 *
 * Sin dependencias: se ejercita con Node puro desde test/speech-chunker.test.js.
 */

// Cierres de frase. Los dos puntos entran a proposito ("Sus tareas de hoy:")
// porque suelen preceder a una lista larga y dan un corte natural muy temprano.
const ENDERS = '.!?…:';

function isTableLine(line) {
  return /^\s*\|/.test(line);
}

/**
 * ¿Cae `end` dentro de un bloque ``` abierto?
 *
 * ⚠️ No basta con mirar si el BUFFER acaba dentro de una valla: eso solo dice
 * si el bloque esta cerrado, no si el corte cae dentro. Lo encontro una prueba:
 * con el bloque ya cerrado, el primer salto de linea valido estaba justo
 * despues de ```bash, o sea DENTRO — y el bloque se partia en dos.
 */
function insideFence(buf, end) {
  const fences = (buf.slice(0, end).match(/```/g) || []).length;
  return fences % 2 === 1;
}

/**
 * ¿Se puede cortar justo en `end` sin partir una tabla ni un bloque de codigo?
 * Mira la linea que termina ahi y la que empieza despues.
 */
function safeCut(buf, end) {
  if (insideFence(buf, end)) return false;

  const before = buf.slice(0, end);
  const currentLine = before.slice(before.lastIndexOf('\n') + 1);
  if (isTableLine(currentLine)) return false;

  const after = buf.slice(end);
  const nl = after.indexOf('\n');
  const nextLine = nl === -1 ? after : after.slice(0, nl);
  return !isTableLine(nextLine);
}

/**
 * Primer corte valido a partir de `minChars`, o 0 si todavia no hay ninguno.
 * Con `force` (flujo cerrado) se acepta lo que quede aunque no cierre frase.
 */
function findCut(buf, minChars, force) {
  if (!buf) return 0;

  // Bloque de codigo abierto: se espera a que cierre. Un ``` sin pareja al
  // cerrar el flujo se emite igual — mejor leerlo raro que perderlo.
  const fences = (buf.match(/```/g) || []).length;
  if (fences % 2 === 1 && !force) return 0;

  for (let i = 0; i < buf.length; i++) {
    const ch = buf[i];
    let end = -1;

    if (ch === '\n') {
      end = i + 1;
    } else if (ENDERS.includes(ch)) {
      const next = buf[i + 1];
      if (next === undefined) {
        if (force) end = i + 1; // ver regla 2 en la cabecera
      } else if (/\s/.test(next)) {
        end = i + 1;
      }
    }

    if (end < minChars) continue;
    if (!safeCut(buf, end)) continue;
    return end;
  }

  return force ? buf.length : 0;
}

/**
 * @param {number} firstMinChars Corte minimo del PRIMER fragmento. Muy corto a
 *   proposito: es el unico que el señor espera de verdad, asi que interesa
 *   soltarlo cuanto antes aunque sea una frase de tres palabras. Estaba en 24 y
 *   una prueba lo pillo: "Buenas tardes, señor." son 21 caracteres, o sea que
 *   el saludo NO cortaba y la respuesta entera salia de una pieza — justo el
 *   caso mas comun y el que mas se nota.
 * @param {number} minChars Corte minimo del resto. Mas largo porque ya suenan
 *   solapados con la reproduccion, y trozos muy cortos hacen que la voz suene
 *   a tirones (cada fragmento es un WAV independiente, con su micro-corte).
 */
function createSpeechChunker({ firstMinChars = 12, minChars = 110 } = {}) {
  let buf = '';
  let emitted = 0;

  function drain(force) {
    const out = [];
    for (;;) {
      const cut = findCut(buf, emitted === 0 ? firstMinChars : minChars, force);
      if (!cut) break;
      const piece = buf.slice(0, cut).trim();
      buf = buf.slice(cut);
      if (piece) {
        out.push(piece);
        emitted += 1;
      }
    }
    return out;
  }

  return {
    /** Alimenta un delta del SSE; devuelve los fragmentos ya listos para hablar. */
    push(delta) {
      buf += delta || '';
      return drain(false);
    },
    /** Flujo cerrado: devuelve lo que quede, cierre frase o no. */
    flush() {
      return drain(true);
    },
    get pending() {
      return buf;
    },
  };
}

module.exports = { createSpeechChunker, findCut, safeCut, isTableLine };

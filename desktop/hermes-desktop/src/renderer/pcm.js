'use strict';
/**
 * Captura de audio a PCM crudo: buffer circular con PRE-ROLL, remuestreo y WAV.
 *
 * ⚠️ Este archivo existe por un fallo real y muy concreto de la burbuja: con
 * `MediaRecorder` la grabacion arrancaba DESPUES de que el VAD detectara voz,
 * o sea ~200-300 ms tarde. Para una frase larga da igual; para "Hey Hermes"
 * —dos palabras, ~800 ms— eso se come casi toda la primera silaba, y Whisper
 * recibia "y Hermes" / "ermes" / nada reconocible. Resultado: decir "Hey
 * Hermes" no despertaba nada y no habia ni un log que lo explicara.
 *
 * La solucion es un buffer circular que va guardando SIEMPRE el ultimo medio
 * segundo de microfono. Cuando el VAD dice "esto es voz", el arranque real de
 * la frase ya esta grabado: se rebobina y no se pierde nada.
 *
 * Con MediaRecorder eso no se puede hacer limpio (el webm solo lleva cabecera
 * en el primer trozo, asi que no se pueden coger trozos del medio y armar un
 * fichero valido). De ahi el PCM crudo y el WAV a mano: es determinista y se
 * puede verificar byte a byte.
 *
 * Doble uso a proposito: el renderer lo carga como <script> clasico y las
 * pruebas lo cargan con require() — sin duplicar el codigo en dos sitios.
 */

/**
 * Buffer circular de muestras float. `capacity` en muestras.
 * Cuando se llena, sobreescribe lo mas viejo (que es exactamente lo que
 * queremos: solo interesa el pasado reciente).
 */
function createRingBuffer(capacity) {
  const data = new Float32Array(capacity);
  let written = 0; // total historico, no el indice

  return {
    capacity,
    get written() {
      return written;
    },
    write(chunk) {
      for (let i = 0; i < chunk.length; i++) {
        data[(written + i) % capacity] = chunk[i];
      }
      written += chunk.length;
    },
    /** Las ultimas `n` muestras, en orden cronologico. */
    readLast(n) {
      const count = Math.min(n, capacity, written);
      const out = new Float32Array(count);
      const start = written - count;
      for (let i = 0; i < count; i++) {
        out[i] = data[(start + i) % capacity];
      }
      return out;
    },
    reset() {
      written = 0;
      data.fill(0);
    },
  };
}

/**
 * Baja la frecuencia de muestreo promediando bloques (filtro de caja).
 *
 * Se va a 16 kHz porque es la tasa NATIVA de Whisper: mandar 48 kHz no mejora
 * la transcripcion ni un poco y triplica lo que sube por el tunel. El promedio
 * (en vez de coger 1 de cada 3 muestras) evita el aliasing que mete siseo y
 * empeora el reconocimiento.
 */
function downsample(input, fromRate, toRate) {
  if (toRate === fromRate) return input;
  if (toRate > fromRate) throw new Error('downsample solo baja la tasa, no la sube');

  const ratio = fromRate / toRate;
  const outLen = Math.floor(input.length / ratio);
  const out = new Float32Array(outLen);

  for (let i = 0; i < outLen; i++) {
    const start = Math.floor(i * ratio);
    const end = Math.min(input.length, Math.floor((i + 1) * ratio));
    let sum = 0;
    let n = 0;
    for (let j = start; j < end; j++) {
      sum += input[j];
      n += 1;
    }
    out[i] = n ? sum / n : 0;
  }
  return out;
}

/**
 * Une los bloques de una frase en un solo Float32Array.
 *
 * ⚠️ Calcula el tamaño SUMANDO los bloques, no leyendo un contador de fuera, y
 * eso es el arreglo de un fallo real que dejo la burbuja completamente muda:
 * `finishCapture()` reservaba el destino con `totalSampleCount`, pero justo
 * antes llamaba a `discardCapture()`, que pone ese contador a cero. O sea que
 * reservaba un array de longitud 0 y al escribir el primer bloque petaba con
 * `RangeError: offset is out of bounds`. El señor hablaba, el VAD lo detectaba
 * (picos de 0.52 en el log, con el umbral en 0.02) y no pasaba absolutamente
 * nada: ni transcripcion, ni respuesta, ni mensaje de error visible.
 *
 * Con la longitud derivada de los propios datos, ese desajuste ya no es
 * expresable: no hay contador que pueda mentir.
 */
function concatBlocks(blocks) {
  let total = 0;
  for (const b of blocks) total += b.length;

  const out = new Float32Array(total);
  let offset = 0;
  for (const b of blocks) {
    out.set(b, offset);
    offset += b.length;
  }
  return out;
}

/** RMS (0..1) de un bloque de muestras. Es la medida que usa el VAD. */
function rms(samples) {
  if (!samples.length) return 0;
  let sum = 0;
  for (let i = 0; i < samples.length; i++) sum += samples[i] * samples[i];
  return Math.sqrt(sum / samples.length);
}

/**
 * WAV mono de 16 bits (PCM sin comprimir) a partir de muestras float -1..1.
 * Devuelve un ArrayBuffer listo para subir.
 */
function encodeWav(samples, sampleRate) {
  const bytesPerSample = 2;
  const dataBytes = samples.length * bytesPerSample;
  const buffer = new ArrayBuffer(44 + dataBytes);
  const view = new DataView(buffer);

  const writeAscii = (offset, text) => {
    for (let i = 0; i < text.length; i++) view.setUint8(offset + i, text.charCodeAt(i));
  };

  writeAscii(0, 'RIFF');
  view.setUint32(4, 36 + dataBytes, true);
  writeAscii(8, 'WAVE');
  writeAscii(12, 'fmt ');
  view.setUint32(16, 16, true); // tamaño del bloque fmt
  view.setUint16(20, 1, true); // 1 = PCM
  view.setUint16(22, 1, true); // mono
  view.setUint32(24, sampleRate, true);
  view.setUint32(28, sampleRate * bytesPerSample, true); // bytes por segundo
  view.setUint16(32, bytesPerSample, true); // alineacion de bloque
  view.setUint16(34, 16, true); // bits por muestra
  writeAscii(36, 'data');
  view.setUint32(40, dataBytes, true);

  let offset = 44;
  for (let i = 0; i < samples.length; i++) {
    // Recorte antes de escalar: una muestra fuera de rango daria la vuelta y
    // sonaria como un chasquido brutal en medio de la frase.
    const s = Math.max(-1, Math.min(1, samples[i]));
    // El redondeo es explicito a proposito: `setInt16` trunca hacia cero por
    // su cuenta, lo que funciona pero deja el comportamiento en manos de un
    // detalle del motor en vez de escrito aqui.
    view.setInt16(offset, Math.round(s < 0 ? s * 0x8000 : s * 0x7fff), true);
    offset += 2;
  }
  return buffer;
}

/**
 * De los bloques que acumulo el VAD al WAV que se sube a Whisper.
 *
 * ⚠️ Existe para que la prueba end-to-end ejercite el codigo DE VERDAD. Antes,
 * `test/voice-pipeline-e2e.js` armaba el WAV con un ayudante propio que imitaba
 * lo que hacia la burbuja — y por eso paso limpio mientras la burbuja estaba
 * rota: la prueba nunca ejecuto la conversion real. Con la conversion aqui, en
 * una funcion pura que llaman los dos, esa clase de punto ciego desaparece.
 */
function blocksToWav(blocks, fromRate, toRate) {
  return encodeWav(downsample(concatBlocks(blocks), fromRate, toRate), toRate);
}

// Doble uso: <script> en el renderer, require() en las pruebas.
if (typeof module !== 'undefined' && module.exports) {
  module.exports = { createRingBuffer, downsample, concatBlocks, blocksToWav, rms, encodeWav };
}

'use strict';
/**
 * Pruebas de la captura PCM: buffer circular (pre-roll), remuestreo y WAV.
 * `node test/pcm.test.js`
 *
 * Carga el MISMO fichero que el renderer (src/renderer/pcm.js): si algo se
 * rompe ahi, salta aqui, no en produccion.
 */
const assert = require('assert');
const { createRingBuffer, downsample, concatBlocks, rms, encodeWav } = require('../src/renderer/pcm');

let pasadas = 0;
let fallos = 0;

function prueba(nombre, fn) {
  try {
    fn();
    pasadas += 1;
  } catch (err) {
    fallos += 1;
    console.error(`  ✗ ${nombre}\n      ${err.message}`);
  }
}

const casi = (a, b, tol = 1e-6) => Math.abs(a - b) <= tol;

// ── buffer circular: es lo que salva el arranque de "Hey Hermes" ─────────

prueba('devuelve las ultimas muestras cuando aun no se ha llenado', () => {
  const ring = createRingBuffer(10);
  ring.write(new Float32Array([1, 2, 3]));
  assert.deepStrictEqual(Array.from(ring.readLast(10)), [1, 2, 3]);
});

prueba('al desbordar conserva lo RECIENTE y descarta lo viejo', () => {
  const ring = createRingBuffer(4);
  ring.write(new Float32Array([1, 2, 3, 4, 5, 6]));
  // 1 y 2 se han perdido a proposito: solo interesa el pasado inmediato.
  assert.deepStrictEqual(Array.from(ring.readLast(4)), [3, 4, 5, 6]);
});

prueba('el orden cronologico se mantiene tras dar la vuelta varias veces', () => {
  const ring = createRingBuffer(5);
  for (let i = 1; i <= 23; i++) ring.write(new Float32Array([i]));
  assert.deepStrictEqual(Array.from(ring.readLast(5)), [19, 20, 21, 22, 23]);
});

prueba('escrituras en bloques dan el mismo resultado que muestra a muestra', () => {
  const porBloques = createRingBuffer(6);
  const porMuestras = createRingBuffer(6);
  const datos = [3, 1, 4, 1, 5, 9, 2, 6, 5, 3, 5];
  porBloques.write(new Float32Array(datos.slice(0, 4)));
  porBloques.write(new Float32Array(datos.slice(4)));
  for (const d of datos) porMuestras.write(new Float32Array([d]));
  assert.deepStrictEqual(Array.from(porBloques.readLast(6)), Array.from(porMuestras.readLast(6)));
});

prueba('pedir mas de lo escrito devuelve solo lo que hay', () => {
  const ring = createRingBuffer(100);
  ring.write(new Float32Array([7, 8]));
  assert.strictEqual(ring.readLast(50).length, 2);
});

prueba('reset vacia el pre-roll (no arrastrar la voz de Hermes a la frase siguiente)', () => {
  const ring = createRingBuffer(4);
  ring.write(new Float32Array([1, 2, 3, 4]));
  ring.reset();
  assert.strictEqual(ring.readLast(4).length, 0);
});

// ── unir bloques: el fallo que dejo la burbuja muda ─────────────────────

prueba('concatBlocks une en orden y con la longitud total', () => {
  const salida = concatBlocks([
    new Float32Array([1, 2]),
    new Float32Array([3]),
    new Float32Array([4, 5, 6]),
  ]);
  assert.strictEqual(salida.length, 6);
  assert.deepStrictEqual(Array.from(salida), [1, 2, 3, 4, 5, 6]);
});

prueba('concatBlocks con lista vacia devuelve un array vacio', () => {
  assert.strictEqual(concatBlocks([]).length, 0);
});

prueba('concatBlocks con bloques vacios de por medio no se descoloca', () => {
  const salida = concatBlocks([
    new Float32Array([1]),
    new Float32Array(0),
    new Float32Array([2, 3]),
  ]);
  assert.deepStrictEqual(Array.from(salida), [1, 2, 3]);
});

prueba('concatBlocks deriva el tamaño de los datos, NO de un contador externo', () => {
  // Esta es LA prueba de regresion. El fallo real: `finishCapture()` reservaba
  // el destino con `totalSampleCount`, pero `discardCapture()` acababa de
  // ponerlo a cero, asi que se reservaba longitud 0 y el primer `set()` lanzaba
  // "RangeError: offset is out of bounds". El señor hablaba y no pasaba nada:
  // ni transcripcion, ni respuesta, ni error visible en pantalla.
  //
  // Se reproduce aqui la version vieja para dejar constancia de que fallaba,
  // y se comprueba que la nueva es inmune por construccion.
  const bloques = [new Float32Array(600), new Float32Array(1024), new Float32Array(1024)];
  const contadorCorrupto = 0; // lo que valia totalSampleCount tras discardCapture()

  assert.throws(
    () => {
      const destino = new Float32Array(contadorCorrupto);
      let offset = 0;
      for (const b of bloques) {
        destino.set(b, offset);
        offset += b.length;
      }
    },
    /offset is out of bounds/,
    'la version vieja deberia seguir fallando; si no, esta prueba no prueba nada'
  );

  // La nueva ni siquiera acepta un contador, asi que no hay nada que corromper.
  assert.strictEqual(concatBlocks(bloques).length, 2648);
});

// ── remuestreo ──────────────────────────────────────────────────────────

prueba('48 kHz -> 16 kHz promedia de tres en tres', () => {
  const entrada = new Float32Array([0, 3, 6, 1, 1, 1, -3, 0, 3]);
  const salida = downsample(entrada, 48000, 16000);
  assert.strictEqual(salida.length, 3);
  assert.ok(casi(salida[0], 3), `esperaba 3, dio ${salida[0]}`);
  assert.ok(casi(salida[1], 1), `esperaba 1, dio ${salida[1]}`);
  assert.ok(casi(salida[2], 0), `esperaba 0, dio ${salida[2]}`);
});

prueba('misma tasa devuelve la entrada intacta', () => {
  const entrada = new Float32Array([0.5, -0.5]);
  assert.strictEqual(downsample(entrada, 16000, 16000), entrada);
});

prueba('44.1 kHz -> 16 kHz (ratio no entero) sale con la duracion correcta', () => {
  const entrada = new Float32Array(44100); // 1 segundo
  const salida = downsample(entrada, 44100, 16000);
  // 44100/16000 = 2.75625 -> floor(44100/2.75625) = 16000
  assert.strictEqual(salida.length, 16000);
});

prueba('subir la tasa esta prohibido explicitamente', () => {
  assert.throws(() => downsample(new Float32Array(10), 16000, 48000), /solo baja la tasa/);
});

prueba('el promediado atenua una señal que alterna en cada muestra', () => {
  // +1,-1,+1,... es la frecuencia de Nyquist: al bajar a 1/3 debe casi
  // desaparecer. Con un remuestreo "coger 1 de cada 3" saldria a plena
  // amplitud, que es exactamente el aliasing que empeora la transcripcion.
  const entrada = new Float32Array(300);
  for (let i = 0; i < entrada.length; i++) entrada[i] = i % 2 === 0 ? 1 : -1;
  const salida = downsample(entrada, 48000, 16000);
  assert.ok(rms(salida) < 0.5, `esperaba atenuacion, RMS quedo en ${rms(salida).toFixed(3)}`);
});

// ── RMS ─────────────────────────────────────────────────────────────────

prueba('RMS del silencio es cero y el de la saturacion es uno', () => {
  assert.strictEqual(rms(new Float32Array(64)), 0);
  const lleno = new Float32Array(64).fill(1);
  assert.ok(casi(rms(lleno), 1));
});

prueba('RMS de un bloque vacio no revienta', () => {
  assert.strictEqual(rms(new Float32Array(0)), 0);
});

// ── WAV: la cabecera tiene que ser exacta o Whisper lo rechaza ───────────

function leerCabecera(buf) {
  const v = new DataView(buf);
  const ascii = (o, n) =>
    Array.from({ length: n }, (_, i) => String.fromCharCode(v.getUint8(o + i))).join('');
  return {
    riff: ascii(0, 4),
    tamanoTotal: v.getUint32(4, true),
    wave: ascii(8, 4),
    fmt: ascii(12, 4),
    tamanoFmt: v.getUint32(16, true),
    formato: v.getUint16(20, true),
    canales: v.getUint16(22, true),
    tasa: v.getUint32(24, true),
    bytesPorSegundo: v.getUint32(28, true),
    alineacion: v.getUint16(32, true),
    bits: v.getUint16(34, true),
    data: ascii(36, 4),
    tamanoDatos: v.getUint32(40, true),
  };
}

prueba('la cabecera WAV es PCM mono de 16 bits a la tasa indicada', () => {
  const buf = encodeWav(new Float32Array(1600), 16000);
  const h = leerCabecera(buf);
  assert.strictEqual(h.riff, 'RIFF');
  assert.strictEqual(h.wave, 'WAVE');
  assert.strictEqual(h.fmt, 'fmt ');
  assert.strictEqual(h.data, 'data');
  assert.strictEqual(h.tamanoFmt, 16);
  assert.strictEqual(h.formato, 1); // PCM sin comprimir
  assert.strictEqual(h.canales, 1);
  assert.strictEqual(h.tasa, 16000);
  assert.strictEqual(h.bits, 16);
  assert.strictEqual(h.alineacion, 2);
  assert.strictEqual(h.bytesPorSegundo, 32000);
});

prueba('los tamaños declarados cuadran con el buffer real', () => {
  const muestras = 1234;
  const buf = encodeWav(new Float32Array(muestras), 16000);
  const h = leerCabecera(buf);
  assert.strictEqual(buf.byteLength, 44 + muestras * 2);
  assert.strictEqual(h.tamanoDatos, muestras * 2);
  assert.strictEqual(h.tamanoTotal, 36 + muestras * 2);
});

prueba('las muestras se escriben en 16 bits con signo, little endian', () => {
  const buf = encodeWav(new Float32Array([0, 1, -1, 0.5]), 16000);
  const v = new DataView(buf);
  assert.strictEqual(v.getInt16(44, true), 0);
  assert.strictEqual(v.getInt16(46, true), 32767); // +1 -> maximo positivo
  assert.strictEqual(v.getInt16(48, true), -32768); // -1 -> minimo negativo
  assert.strictEqual(v.getInt16(50, true), Math.round(0.5 * 32767));
});

prueba('las muestras fuera de rango se recortan, no dan la vuelta', () => {
  // Sin el recorte, 1.5 daria un entero desbordado y sonaria como un chasquido
  // brutal en medio de la frase (y Whisper lo oiria).
  const buf = encodeWav(new Float32Array([1.5, -2.7]), 16000);
  const v = new DataView(buf);
  assert.strictEqual(v.getInt16(44, true), 32767);
  assert.strictEqual(v.getInt16(46, true), -32768);
});

prueba('un WAV sin muestras sigue siendo un fichero valido', () => {
  const buf = encodeWav(new Float32Array(0), 16000);
  assert.strictEqual(buf.byteLength, 44);
  assert.strictEqual(leerCabecera(buf).tamanoDatos, 0);
});

// ── el flujo completo, tal como lo usa la burbuja ────────────────────────

prueba('pre-roll + frase -> WAV con la duracion total esperada', () => {
  const tasa = 48000;
  const preRoll = Math.round(0.6 * tasa); // PRE_ROLL_MS
  const ring = createRingBuffer(preRoll);

  // 2 segundos de "ambiente" entran al circular; solo deben sobrevivir 0.6 s.
  for (let i = 0; i < (2 * tasa) / 1024; i++) ring.write(new Float32Array(1024).fill(0.001));

  const rescatado = ring.readLast(preRoll);
  assert.strictEqual(rescatado.length, preRoll, 'el pre-roll no tiene la longitud pedida');

  // 1 segundo de voz detras.
  const voz = new Float32Array(tasa).fill(0.3);
  const total = new Float32Array(rescatado.length + voz.length);
  total.set(rescatado, 0);
  total.set(voz, rescatado.length);

  const wav = encodeWav(downsample(total, tasa, 16000), 16000);
  const h = leerCabecera(wav);
  const segundos = h.tamanoDatos / 2 / 16000;
  assert.ok(casi(segundos, 1.6, 0.01), `esperaba ~1.6 s de audio, dio ${segundos.toFixed(3)} s`);
});

console.log(`\npcm: ${pasadas} pasadas, ${fallos} fallos`);
process.exit(fallos ? 1 : 0);

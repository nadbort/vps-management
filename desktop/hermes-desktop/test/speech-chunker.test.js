'use strict';
/** Pruebas del troceado por frases. `node test/speech-chunker.test.js` */
const assert = require('assert');
const { createSpeechChunker, safeCut, isTableLine } = require('../src/speech-chunker');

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

/** Simula el SSE: mete el texto en trozos de `n` caracteres. */
function trocear(texto, n = 7) {
  const chunker = createSpeechChunker();
  const salida = [];
  for (let i = 0; i < texto.length; i += n) {
    salida.push(...chunker.push(texto.slice(i, i + n)));
  }
  salida.push(...chunker.flush());
  return salida;
}

// ── lo basico ───────────────────────────────────────────────────────────

prueba('una frase corta sale entera al cerrar el flujo', () => {
  assert.deepStrictEqual(trocear('Listo.'), ['Listo.']);
});

prueba('el primer fragmento se suelta pronto, en la primera frase', () => {
  const partes = trocear(
    'Buenas tardes, señor. Tiene tres tareas pendientes para hoy y una reunion a las cuatro de la tarde.'
  );
  assert.ok(partes.length >= 2, `esperaba varios fragmentos, hubo ${partes.length}`);
  assert.strictEqual(partes[0], 'Buenas tardes, señor.');
});

prueba('no se pierde ni se duplica texto al trocear', () => {
  const texto =
    'Primero reviso el calendario. Luego confirmo las tareas pendientes. ' +
    'Hay tres cosas para hoy y ninguna urgente, señor. Le aviso si cambia algo.';
  for (const tamano of [1, 3, 7, 20, 500]) {
    const junto = trocear(texto, tamano).join(' ').replace(/\s+/g, ' ');
    assert.strictEqual(junto, texto.replace(/\s+/g, ' '), `con trozos de ${tamano} caracteres`);
  }
});

prueba('los dos puntos cortan (dan un primer fragmento muy temprano)', () => {
  const partes = trocear('Sus tareas de hoy, señor: revisar el informe, llamar al banco y confirmar la cita.');
  assert.strictEqual(partes[0], 'Sus tareas de hoy, señor:');
});

// ── la regla del punto al final del buffer ──────────────────────────────

prueba('NO corta en un punto decimal partido entre dos deltas', () => {
  // "7." llega en un delta y "5 tareas" en el siguiente. Si se cortara ahi,
  // el TTS diria "siete punto" y luego "cinco tareas" como frases separadas.
  const chunker = createSpeechChunker({ firstMinChars: 1 });
  assert.deepStrictEqual(chunker.push('Ha completado 7.'), []);
  const resto = chunker.push('5 de las tareas de esta semana, señor.');
  assert.deepStrictEqual(resto.concat(chunker.flush()), [
    'Ha completado 7.5 de las tareas de esta semana, señor.',
  ]);
});

prueba('un punto seguido de espacio SI corta', () => {
  const chunker = createSpeechChunker({ firstMinChars: 1 });
  assert.deepStrictEqual(chunker.push('Hecho. '), ['Hecho.']);
});

// ── tablas: la razon de ser de safeCut ──────────────────────────────────

prueba('isTableLine reconoce las filas de tabla', () => {
  assert.ok(isTableLine('| Tarea | Estado |'));
  assert.ok(isTableLine('   | sangrada |'));
  assert.ok(!isTableLine('Texto normal.'));
  assert.ok(!isTableLine('a | b'));
});

prueba('una tabla NO se parte por la mitad', () => {
  const texto =
    'Sus tareas, señor:\n' +
    '| Tarea | Estado |\n' +
    '| --- | --- |\n' +
    '| Informe | pendiente |\n' +
    '| Banco | hecho |\n' +
    'Eso es todo.';
  const partes = trocear(texto, 5);

  // Ninguna parte puede contener filas de tabla y quedarse a medias: la tabla
  // entera tiene que viajar en un solo fragmento, porque normalizeForTts la
  // convierte a frases leyendo la cabecera junto con las filas.
  const conTabla = partes.filter((p) => p.includes('|'));
  assert.strictEqual(conTabla.length, 1, `la tabla se repartio en ${conTabla.length} fragmentos`);
  const tabla = conTabla[0];
  assert.ok(tabla.includes('| Tarea | Estado |'), 'falta la cabecera');
  assert.ok(tabla.includes('| Informe | pendiente |'), 'falta una fila');
  assert.ok(tabla.includes('| Banco | hecho |'), 'falta la ultima fila');
});

prueba('safeCut rechaza cortar dentro de una tabla', () => {
  const buf = '| a | b |\n| c | d |\n';
  assert.ok(!safeCut(buf, 10), 'no deberia poder cortar entre dos filas');
});

// ── bloques de codigo ───────────────────────────────────────────────────

prueba('un bloque de codigo no se parte', () => {
  const texto = 'Ejecute esto, señor:\n```bash\ndocker ps\ndocker logs hermes\n```\nY ya esta.';
  const partes = trocear(texto, 4);
  const conCodigo = partes.filter((p) => p.includes('```'));
  assert.strictEqual(conCodigo.length, 1, 'el bloque de codigo se repartio');
  assert.ok(conCodigo[0].includes('docker ps') && conCodigo[0].includes('docker logs hermes'));
});

prueba('un bloque de codigo sin cerrar se emite igual al cerrar el flujo', () => {
  const chunker = createSpeechChunker();
  chunker.push('Mire esto:\n```bash\ndocker ps');
  const resto = chunker.flush();
  assert.ok(resto.join(' ').includes('docker ps'), 'se perdio texto de un bloque sin cerrar');
});

// ── vacios y casos degenerados ──────────────────────────────────────────

prueba('deltas vacios no producen fragmentos', () => {
  const chunker = createSpeechChunker();
  assert.deepStrictEqual(chunker.push(''), []);
  assert.deepStrictEqual(chunker.push(undefined), []);
  assert.deepStrictEqual(chunker.flush(), []);
});

prueba('solo espacios no produce fragmentos', () => {
  assert.deepStrictEqual(trocear('   \n\n  '), []);
});

prueba('un texto largo sin ningun punto sale entero al cerrar', () => {
  const texto = 'a'.repeat(400);
  assert.deepStrictEqual(trocear(texto, 13), [texto]);
});

prueba('en una lista, ningun elemento se parte por la mitad', () => {
  // Lo que importa NO es que haya un fragmento por elemento: agrupar dos
  // elementos cortos en uno esta bien (menos costuras al reproducir, y a esas
  // alturas la voz ya suena, asi que la latencia da igual). Lo que no puede
  // pasar es que un elemento salga cortado a mitad de frase.
  const items = [
    '- Revisar el informe trimestral antes del viernes',
    '- Llamar al banco para confirmar la transferencia',
    '- Preparar la presentacion del lunes por la mañana',
  ];
  const texto = `Pendientes, señor:\n${items.join('\n')}\n`;
  const partes = trocear(texto, 6);

  assert.ok(partes.length >= 2, `esperaba varios fragmentos, hubo ${partes.length}`);
  for (const item of items) {
    const dentro = partes.filter((p) => p.includes(item));
    assert.strictEqual(dentro.length, 1, `el elemento "${item}" no aparece intacto en un solo fragmento`);
  }
});

console.log(`\nspeech-chunker: ${pasadas} pasadas, ${fallos} fallos`);
process.exit(fallos ? 1 : 0);

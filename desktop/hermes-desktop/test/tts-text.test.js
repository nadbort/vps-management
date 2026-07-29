'use strict';
/**
 * Pruebas del normalizador de texto para TTS. Node puro, sin dependencias:
 *   node test/tts-text.test.js
 */
const {
  normalizeForTts,
  enteroAPalabras,
  numeroAPalabras,
} = require('../src/tts-text');

let fallos = 0;
let total = 0;

function eq(actual, esperado, nombre) {
  total += 1;
  if (actual === esperado) {
    console.log(`OK    ${nombre}`);
  } else {
    fallos += 1;
    console.log(`FALLA ${nombre}`);
    console.log(`      esperado: ${JSON.stringify(esperado)}`);
    console.log(`      obtenido: ${JSON.stringify(actual)}`);
  }
}

function contiene(texto, fragmento, nombre) {
  total += 1;
  if (texto.includes(fragmento)) {
    console.log(`OK    ${nombre}`);
  } else {
    fallos += 1;
    console.log(`FALLA ${nombre}`);
    console.log(`      no contiene: ${JSON.stringify(fragmento)}`);
    console.log(`      en:          ${JSON.stringify(texto)}`);
  }
}

function noContiene(texto, fragmento, nombre) {
  total += 1;
  if (!texto.includes(fragmento)) {
    console.log(`OK    ${nombre}`);
  } else {
    fallos += 1;
    console.log(`FALLA ${nombre}  (aparece ${JSON.stringify(fragmento)} en ${JSON.stringify(texto)})`);
  }
}

console.log('\n── Enteros ─────────────────────────────────────────');
eq(enteroAPalabras(0), 'cero', '0');
eq(enteroAPalabras(7), 'siete', '7');
eq(enteroAPalabras(15), 'quince', '15');
eq(enteroAPalabras(16), 'dieciséis', '16');
eq(enteroAPalabras(21), 'veintiuno', '21');
eq(enteroAPalabras(31), 'treinta y uno', '31');
eq(enteroAPalabras(100), 'cien', '100');
eq(enteroAPalabras(101), 'ciento uno', '101');
eq(enteroAPalabras(200), 'doscientos', '200');
eq(enteroAPalabras(500), 'quinientos', '500');
eq(enteroAPalabras(700), 'setecientos', '700');
eq(enteroAPalabras(999), 'novecientos noventa y nueve', '999');
eq(enteroAPalabras(1000), 'mil', '1000 (no "un mil")');
eq(enteroAPalabras(7000), 'siete mil', '7000');
eq(enteroAPalabras(21000), 'veintiún mil', '21000 (apócope)');
eq(enteroAPalabras(31000), 'treinta y un mil', '31000 (apócope)');
eq(enteroAPalabras(100000), 'cien mil', '100000');
eq(enteroAPalabras(1000000), 'un millón', '1000000');
eq(enteroAPalabras(2000000), 'dos millones', '2000000');
eq(enteroAPalabras(1234567), 'un millón doscientos treinta y cuatro mil quinientos sesenta y siete', '1234567');
eq(enteroAPalabras(2026), 'dos mil veintiséis', '2026');

console.log('\n── Los dos casos que pidió el señor ─────────────────');
eq(numeroAPalabras('7.000'), 'siete mil', '7.000 → siete mil');
eq(numeroAPalabras('7.2'), 'siete punto dos', '7.2 → siete punto dos');

console.log('\n── Separadores: miles vs decimal ────────────────────');
eq(numeroAPalabras('7,000'), 'siete mil', '7,000 (coma como miles)');
eq(numeroAPalabras('7,2'), 'siete punto dos', '7,2 (coma decimal)');
eq(numeroAPalabras('1.234.567'), 'un millón doscientos treinta y cuatro mil quinientos sesenta y siete', '1.234.567');
eq(numeroAPalabras('7.25'), 'siete punto dos cinco', '7.25 (2 decimales)');
eq(numeroAPalabras('-15'), 'menos quince', 'negativo');

console.log('\n── Símbolos ────────────────────────────────────────');
let r;
r = normalizeForTts('Subió un 50% este mes.');
contiene(r, 'cincuenta por ciento', 'porcentaje');
r = normalizeForTts('Cuesta $1.500 en total.');
contiene(r, 'mil quinientos pesos', 'pesos');
r = normalizeForTts('Son USD 20 exactos.');
contiene(r, 'veinte dólares', 'dólares');
r = normalizeForTts('Hacen 30°C hoy.');
contiene(r, 'treinta grados', 'grados');
r = normalizeForTts('Ana & Luis vienen.');
contiene(r, 'Ana y Luis', 'ampersand');

console.log('\n── Horas y fechas ──────────────────────────────────');
r = normalizeForTts('La reunión es a las 14:30.');
contiene(r, 'catorce treinta', 'hora con minutos');
r = normalizeForTts('Empieza a las 9:00.');
contiene(r, 'nueve horas', 'hora en punto');
r = normalizeForTts('Vence el 28/07/2026.');
contiene(r, 'veintiocho de julio de dos mil veintiséis', 'fecha DD/MM/YYYY');
r = normalizeForTts('Fecha: 2026-07-28.');
contiene(r, 'veintiocho de julio de dos mil veintiséis', 'fecha ISO');

console.log('\n── Markdown fuera ──────────────────────────────────');
r = normalizeForTts('Esto es **muy** importante y *urgente*.');
eq(r, 'Esto es muy importante y urgente.', 'negrita y cursiva');
r = normalizeForTts('## Título\n\nContenido aquí.');
noContiene(r, '#', 'títulos');
r = normalizeForTts('- Primero\n- Segundo\n- Tercero');
noContiene(r, '-', 'viñetas');
r = normalizeForTts('Mira [la documentación](https://ejemplo.com/x) ahí.');
contiene(r, 'la documentación', 'enlace conserva el texto');
noContiene(r, 'http', 'enlace descarta la URL');
r = normalizeForTts('Corre `docker compose up` ahora.');
noContiene(r, '`', 'código inline');
r = normalizeForTts('Texto\n```js\nconst x = 1;\n```\nmás texto.');
noContiene(r, 'const', 'bloque de código eliminado');
r = normalizeForTts('Listo ✅ perfecto 🎉 señor.');
noContiene(r, '✅', 'emojis fuera');

console.log('\n── Tablas → frases ─────────────────────────────────');
const tabla = [
  '| Estado | Tarea |',
  '|:------:|:------|',
  '| Pendiente | Crear header de IOA |',
  '| Hecho | Preparar presentación |',
].join('\n');
r = normalizeForTts(tabla);
// Los dos puntos se convierten en coma en el paso final (el señor pidió solo
// comas y puntos), así que la fila queda "Estado, Pendiente, Tarea, ...".
contiene(r, 'Estado, Pendiente, Tarea, Crear header de IOA.', 'primera fila');
contiene(r, 'Estado, Hecho, Tarea, Preparar presentación.', 'segunda fila');
noContiene(r, '|', 'sin tuberías');

console.log('\n── Puntuación final: solo comas y puntos ───────────');
r = normalizeForTts('¿Está listo? ¡Por supuesto! Bien: seguimos; ahora.');
noContiene(r, '¿', 'sin interrogación de apertura');
noContiene(r, '?', 'sin interrogación');
noContiene(r, '!', 'sin exclamación');
noContiene(r, ';', 'sin punto y coma');
noContiene(r, ':', 'sin dos puntos sueltos');

console.log('\n── Caso realista completo ──────────────────────────');
const real = `## Resumen de hoy

Señor, tiene **3 tareas** pendientes:

| Prioridad | Tarea | Vence |
|---|---|---|
| Alta | Crear header y footer de IOA | 28/07/2026 |
| Media | Presentación para Rappi | 30/07/2026 |

El presupuesto asignado es de $7.000.000 (un 12.5% más que el mes pasado).
Reunión a las 14:30 ✅ — ver [detalles](https://ejemplo.com).`;

r = normalizeForTts(real);
console.log('\nSALIDA:\n' + r + '\n');
noContiene(r, '|', 'sin tuberías');
noContiene(r, '#', 'sin almohadillas');
noContiene(r, '*', 'sin asteriscos');
noContiene(r, '$', 'sin símbolo de moneda');
noContiene(r, '%', 'sin símbolo de porcentaje');
noContiene(r, 'http', 'sin URL');
contiene(r, 'tres tareas', 'número en palabras');
contiene(r, 'siete millones de pesos', 'presupuesto');
contiene(r, 'doce punto cinco por ciento', 'porcentaje decimal');
contiene(r, 'catorce treinta', 'hora');
contiene(r, 'veintiocho de julio de dos mil veintiséis', 'fecha');
eq(/[0-9]/.test(r), false, 'no queda ni un dígito');

console.log(`\n${fallos === 0 ? `TODO OK (${total} pruebas)` : `${fallos}/${total} FALLAN`}`);
process.exit(fallos === 0 ? 0 : 1);

'use strict';
/**
 * Pruebas del reconocedor de "Hey Hermes" / "Gracias Hermes". Node puro:
 *   node test/wake-phrases.test.js
 *
 * Ver test/wake-phrases-audio.js para la verificacion de punta a punta con
 * audio real (Kokoro habla la frase, Whisper la transcribe, esto la detecta).
 */
const { normalize, matchWake, matchSleep } = require('../src/wake-phrases');

let fallos = 0;
let total = 0;

function ok(cond, nombre) {
  total += 1;
  if (cond) {
    console.log(`OK    ${nombre}`);
  } else {
    fallos += 1;
    console.log(`FALLA ${nombre}`);
  }
}

console.log('\n── normalize ────────────────────────────────────────');
ok(normalize('Hermés está aquí') === 'hermes esta aqui', 'quita acentos');
ok(normalize('¡Hola, Hermes!') === 'hola hermes', 'quita puntuacion');
ok(normalize('  mucho   espacio  ') === 'mucho espacio', 'colapsa espacios');
ok(normalize('') === '', 'cadena vacia');
ok(normalize(null) === '', 'null no revienta');

console.log('\n── matchWake: deben despertar ──────────────────────');
ok(matchWake('Hey Hermes')?.matched === true, '"Hey Hermes"');
ok(matchWake('hey hermes')?.matched === true, 'minusculas');
ok(matchWake('Ey Hermes')?.matched === true, '"Ey Hermes" (variante corta)');
ok(matchWake('Oye Hermes')?.matched === true, '"Oye Hermes"');
ok(matchWake('Jey Hermes')?.matched === true, '"Jey Hermes" (mal transcrito)');
ok(matchWake('Hermes')?.matched === true, '"Hermes" a secas');
ok(matchWake('Hermes, ¿qué hora es?')?.matched === true, '"Hermes" + pregunta corta');
ok(matchWake('Hey, Hermez')?.matched === true, 'variante "Hermez"');
ok(matchWake('Ermes')?.matched === true, 'sin la hache inicial');

console.log('\n── matchWake: conserva el resto como comando ───────');
{
  const r = matchWake('Hey Hermes, ¿qué tareas tengo hoy?');
  ok(r?.matched === true, 'detecta despertar con comando pegado');
  ok(r?.remainder === 'que tareas tengo hoy', `remainder correcto (obtuvo: "${r?.remainder}")`);
}
{
  const r = matchWake('Hermes que hora es');
  ok(r?.remainder === 'que hora es', `remainder sin prefijo (obtuvo: "${r?.remainder}")`);
}
{
  const r = matchWake('Hey Hermes');
  ok(r?.remainder === '', 'remainder vacio si solo dice la frase de despertar');
}

console.log('\n── matchWake: NO deben despertar (evitar falsos positivos) ──');
ok(matchWake('') === null, 'cadena vacia');
ok(matchWake('Buenos días Hermes, cómo estás')?.matched !== true, '"Hermes" no es la primera palabra ni tiene prefijo');
ok(matchWake('Voy a preguntarle a Hermes algo')?.matched !== true, 'Hermes mencionado a mitad de frase');
ok(matchWake('Necesito hablar con Hermes sobre el proyecto y las tareas pendientes')?.matched !== true, 'frase larga que solo menciona a Hermes');
ok(matchWake('Buenas tardes señor')?.matched !== true, 'sin la palabra Hermes en absoluto');

console.log('\n── matchSleep: deben cerrar la escucha ─────────────');
ok(matchSleep('Gracias Hermes') === true, '"Gracias Hermes"');
ok(matchSleep('gracias hermes') === true, 'minusculas');
ok(matchSleep('Muchas gracias Hermes') === true, '"Muchas gracias Hermes"');
ok(matchSleep('Gracias Hermes por la ayuda') === true, 'con cola despues');
ok(matchSleep('Hermes, muchas gracias') === true, 'orden invertido: Hermes primero');
ok(matchSleep('Gracias Hermez') === true, 'variante "Hermez"');

console.log('\n── matchSleep: NO deben cerrar (evitar falsos positivos) ──');
ok(matchSleep('') === false, 'cadena vacia');
ok(matchSleep('Gracias por la ayuda') === false, '"gracias" sin Hermes');
ok(matchSleep('Hermes, ¿qué tareas tengo?') === false, 'Hermes sin "gracias"');
ok(
  matchSleep('Gracias por escucharme, mañana quiero hablar de nuevo sobre el tema de Hermes') === false,
  '"gracias" y "Hermes" demasiado lejos entre si'
);

console.log('\n── Caso real: turno completo hablado de un tiron ───');
{
  const r = matchWake('Hey Hermes, agenda una reunión para mañana a las tres');
  ok(r?.matched === true, 'despierta');
  ok(r?.remainder === 'agenda una reunion para manana a las tres', `comando extraido: "${r?.remainder}"`);
}

console.log(`\n${fallos === 0 ? `TODO OK (${total} pruebas)` : `${fallos}/${total} FALLAN`}`);
process.exit(fallos === 0 ? 0 : 1);

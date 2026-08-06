'use strict';
/**
 * Pruebas del reproductor por fragmentos. `node test/speech-player.test.js`
 *
 * Por que existe: es la unica pieza del camino de voz que no se puede observar
 * desde fuera. Si su contabilidad falla, el sintoma es que la burbuja se queda
 * colgada en "hablando" PARA SIEMPRE (nadie resuelve `done`, y `busy` nunca
 * vuelve a null, asi que el VAD deja de escuchar). No hay ningun error, ningun
 * log: se queda muda. Exactamente la clase de fallo que hay que cazar aqui.
 *
 * `Audio`, `Blob` y `URL` se sustituyen por dobles minimos: lo que se prueba es
 * el ORDEN y la contabilidad, no que Chromium reproduzca sonido.
 */
const assert = require('assert');
const path = require('path');

// ── dobles del entorno del navegador ────────────────────────────────────

const reproducidos = []; // orden real de reproduccion
let audiosVivos = 0;
let urlsVivas = 0;
let autoPlay = true; // si false, hay que terminar los audios a mano

class FakeAudio {
  constructor(src) {
    this.src = src;
    this.paused = false;
    this._handlers = {};
    audiosVivos += 1;
    FakeAudio.ultimo = this;
  }

  addEventListener(evento, fn) {
    this._handlers[evento] = fn;
  }

  play() {
    reproducidos.push(this.src);
    if (autoPlay) setImmediate(() => this.finish());
    return Promise.resolve();
  }

  pause() {
    this.paused = true;
  }

  finish() {
    if (this._handlers.ended) this._handlers.ended();
  }

  fail() {
    if (this._handlers.error) this._handlers.error();
  }
}

global.Audio = FakeAudio;
global.Blob = class Blob {
  constructor(partes) {
    this.partes = partes;
  }
};
global.URL = {
  _n: 0,
  createObjectURL(blob) {
    urlsVivas += 1;
    // La etiqueta del blob permite comprobar el ORDEN sin depender de objetos.
    return `blob:${blob.partes[0]}`;
  },
  revokeObjectURL() {
    urlsVivas -= 1;
  },
};

const { createSpeechPlayer } = require(path.join(__dirname, '..', 'src', 'renderer', 'speech-player.js'));

// ── utilidades ──────────────────────────────────────────────────────────

let pasadas = 0;
let fallos = 0;

async function prueba(nombre, fn) {
  reproducidos.length = 0;
  audiosVivos = 0;
  urlsVivas = 0;
  autoPlay = true;
  try {
    await fn();
    pasadas += 1;
  } catch (err) {
    fallos += 1;
    console.error(`  ✗ ${nombre}\n      ${err.message}`);
  }
}

const tick = () => new Promise((r) => setImmediate(r));

/**
 * Resuelve a true si `promesa` termina; a false si sigue pendiente.
 *
 * La espera es por reloj y no por un par de `setImmediate`: reproducir tres
 * fragmentos encadena ~6 turnos del bucle de eventos (cada 'ended' dispara el
 * siguiente), y una version anterior de esta ayuda esperaba solo 2 — daba
 * "sigue pendiente" en un caso que si terminaba. 25 ms sobran para cualquier
 * cadena de estas, y los casos que de verdad se cuelgan no se resuelven nunca,
 * asi que el `false` sigue significando lo que tiene que significar.
 */
function termino(promesa) {
  return Promise.race([
    promesa.then(() => true),
    new Promise((r) => setTimeout(() => r(false), 25)),
  ]);
}

const frag = (seq, etiqueta) => ({ seq, audio: etiqueta, mime: 'audio/wav' });

// ── el caso normal ──────────────────────────────────────────────────────

async function main() {
  await prueba('reproduce los fragmentos en orden de llegada', async () => {
    const p = createSpeechPlayer();
    const s = p.begin();
    p.accept(frag(0, 'a'));
    await tick();
    p.accept(frag(1, 'b'));
    await tick();
    p.end({ total: 2 });
    assert.strictEqual(await termino(s.done), true, 'done nunca se resolvio');
    assert.deepStrictEqual(reproducidos, ['blob:a', 'blob:b']);
  });

  await prueba('reproduce por SEQ aunque lleguen desordenados', async () => {
    // Hoy el main los manda en serie, pero si algun dia se sintetizan en
    // paralelo, oir las frases desordenadas seria un fallo silencioso.
    const p = createSpeechPlayer();
    const s = p.begin();
    p.accept(frag(2, 'c'));
    p.accept(frag(0, 'a'));
    p.accept(frag(1, 'b'));
    p.end({ total: 3 });
    assert.strictEqual(await termino(s.done), true);
    assert.deepStrictEqual(reproducidos, ['blob:a', 'blob:b', 'blob:c']);
  });

  await prueba('espera al fragmento que falta en vez de saltarselo', async () => {
    const p = createSpeechPlayer();
    const s = p.begin();
    p.accept(frag(1, 'b')); // el 0 aun no ha llegado
    await tick();
    assert.deepStrictEqual(reproducidos, [], 'no debia sonar nada sin el fragmento 0');
    p.accept(frag(0, 'a'));
    p.end({ total: 2 });
    assert.strictEqual(await termino(s.done), true);
    assert.deepStrictEqual(reproducidos, ['blob:a', 'blob:b']);
  });

  // ── el fallo que dejaria la burbuja muda ──────────────────────────────

  await prueba('done NO se resuelve mientras falten fragmentos', async () => {
    const p = createSpeechPlayer();
    const s = p.begin();
    p.accept(frag(0, 'a'));
    p.end({ total: 3 }); // faltan el 1 y el 2
    assert.strictEqual(await termino(s.done), false, 'se resolvio antes de tiempo');
  });

  await prueba('una respuesta sin nada que hablar (total 0) resuelve ya', async () => {
    // Pasa de verdad: si el agente contesta solo con una tabla que al
    // normalizar queda vacia, no hay ni un fragmento. Sin esto, la burbuja se
    // quedaria colgada en "hablando" para siempre.
    const p = createSpeechPlayer();
    const s = p.begin();
    p.end({ total: 0 });
    assert.strictEqual(await termino(s.done), true, 'se quedo colgado con total=0');
    assert.deepStrictEqual(reproducidos, []);
  });

  await prueba('end antes de que llegue ningun fragmento y luego llegan', async () => {
    const p = createSpeechPlayer();
    const s = p.begin();
    p.end({ total: 1 });
    assert.strictEqual(await termino(s.done), false);
    p.accept(frag(0, 'a'));
    assert.strictEqual(await termino(s.done), true);
  });

  await prueba('un fragmento que no se puede reproducir no bloquea a los demas', async () => {
    autoPlay = false;
    const p = createSpeechPlayer();
    const s = p.begin();
    p.accept(frag(0, 'a'));
    await tick();
    FakeAudio.ultimo.fail(); // el navegador no pudo con este
    await tick();
    p.accept(frag(1, 'b'));
    await tick();
    FakeAudio.ultimo.finish();
    p.end({ total: 2 });
    assert.strictEqual(await termino(s.done), true, 'un error de reproduccion colgo la cola');
    assert.deepStrictEqual(reproducidos, ['blob:a', 'blob:b']);
  });

  // ── abortar ───────────────────────────────────────────────────────────

  await prueba('abort resuelve done y corta el audio en curso', async () => {
    autoPlay = false;
    const p = createSpeechPlayer();
    const s = p.begin();
    p.accept(frag(0, 'a'));
    await tick();
    const sonando = FakeAudio.ultimo;
    p.abort();
    assert.strictEqual(sonando.paused, true, 'no se paro el audio en curso');
    assert.strictEqual(await termino(s.done), true, 'abort no resolvio done');
  });

  await prueba('los fragmentos que llegan tarde tras un abort se descartan', async () => {
    const p = createSpeechPlayer();
    const s = p.begin();
    p.abort();
    await s.done;
    p.accept(frag(0, 'tarde'));
    p.end({ total: 1 });
    await tick();
    assert.deepStrictEqual(reproducidos, [], 'sono un fragmento de una peticion abortada');
  });

  await prueba('begin aborta la sesion anterior (pregunta nueva pisa la vieja)', async () => {
    autoPlay = false;
    const p = createSpeechPlayer();
    const vieja = p.begin();
    p.accept(frag(0, 'vieja'));
    await tick();

    const nueva = p.begin();
    assert.strictEqual(await termino(vieja.done), true, 'la sesion vieja quedo colgada');

    p.accept(frag(0, 'nueva'));
    await tick();
    FakeAudio.ultimo.finish();
    p.end({ total: 1 });
    assert.strictEqual(await termino(nueva.done), true);
    assert.deepStrictEqual(reproducidos, ['blob:vieja', 'blob:nueva']);
  });

  await prueba('un fragmento de la sesion vieja no suena en la nueva', async () => {
    const p = createSpeechPlayer();
    p.begin();
    const nueva = p.begin();
    p.accept(frag(0, 'a'));
    p.end({ total: 1 });
    await termino(nueva.done);
    assert.deepStrictEqual(reproducidos, ['blob:a']);
  });

  // ── higiene de memoria ────────────────────────────────────────────────

  await prueba('no deja URLs de blob sin liberar', async () => {
    const p = createSpeechPlayer();
    const s = p.begin();
    p.accept(frag(0, 'a'));
    await tick();
    p.accept(frag(1, 'b'));
    await tick();
    p.end({ total: 2 });
    await s.done;
    await tick();
    assert.strictEqual(urlsVivas, 0, `quedaron ${urlsVivas} URLs sin revocar`);
  });

  await prueba('speaking refleja si hay algo sonando o en cola', async () => {
    autoPlay = false;
    const p = createSpeechPlayer();
    assert.strictEqual(p.speaking, false);
    const s = p.begin();
    p.accept(frag(0, 'a'));
    await tick();
    assert.strictEqual(p.speaking, true);
    p.abort();
    await s.done;
    assert.strictEqual(p.speaking, false);
  });

  console.log(`\nspeech-player: ${pasadas} pasadas, ${fallos} fallos`);
  process.exit(fallos ? 1 : 0);
}

main();

'use strict';
/**
 * Reproductor de voz por fragmentos, compartido por la ventana principal y la
 * burbuja (las dos lo cargan como <script>; misma implementacion, sin copiar).
 *
 * El proceso principal trocea la respuesta por frases y va mandando cada
 * fragmento ya sintetizado en cuanto esta (ver speech-chunker.js). Aqui se
 * encolan y se reproducen EN ORDEN, uno detras de otro, mientras los que
 * faltan siguen llegando. Eso es lo que convierte "esperar toda la respuesta"
 * en "empezar a oir la primera frase".
 *
 * Se reproducen por `seq` y no por orden de llegada aunque hoy el main los
 * manda en serie: si algun dia se sintetizan en paralelo, oir las frases
 * desordenadas seria un fallo silencioso e incomprensible. Cuesta tres lineas
 * cerrar la puerta.
 */

function createSpeechPlayer({ onError = () => {} } = {}) {
  let active = null; // sesion de reproduccion en curso
  let audio = null; // <audio> del fragmento que suena ahora

  function stopAudio() {
    if (!audio) return;
    audio.pause();
    if (audio.src) URL.revokeObjectURL(audio.src);
    audio = null;
  }

  function settle(session) {
    // Termina cuando el main ya dijo cuantos fragmentos habia, se han
    // reproducido todos, y no queda ninguno sonando.
    if (session.total === null || session.next < session.total || session.playing) return;
    session.resolve();
  }

  function pump(session) {
    if (session !== active || session.playing) return;

    const chunk = session.queue.get(session.next);
    if (!chunk) {
      settle(session); // puede que ya no falte ninguno
      return;
    }

    session.queue.delete(session.next);
    session.next += 1;
    session.playing = true;

    const blob = new Blob([chunk.audio], { type: chunk.mime || 'audio/wav' });
    const url = URL.createObjectURL(blob);
    audio = new Audio(url);

    const advance = () => {
      URL.revokeObjectURL(url);
      if (session !== active) return;
      session.playing = false;
      pump(session);
    };

    audio.addEventListener('ended', advance, { once: true });
    audio.addEventListener('error', () => {
      onError(new Error('no se pudo reproducir un fragmento de voz'));
      advance();
    }, { once: true });

    audio.play().catch((err) => {
      onError(err);
      advance();
    });
  }

  return {
    /**
     * Abre una sesion de reproduccion nueva (y aborta la anterior, si habia).
     * Devuelve `{done}`: una promesa que se resuelve cuando ha sonado todo.
     */
    begin() {
      this.abort();
      let resolve;
      const done = new Promise((r) => {
        resolve = r;
      });
      active = { queue: new Map(), next: 0, total: null, playing: false, resolve, done };
      return active;
    },

    /** Un fragmento recien sintetizado que llega del proceso principal. */
    accept({ seq, audio: buf, mime }) {
      if (!active) return; // llego tarde, tras un abort: se descarta
      active.queue.set(seq, { audio: buf, mime });
      pump(active);
    },

    /** El main ya sintetizo todo: `total` es cuantos fragmentos hubo. */
    end({ total }) {
      if (!active) return;
      active.total = total;
      pump(active);
      settle(active);
    },

    /** Corta en seco (✕, "Gracias Hermes", o una peticion nueva). */
    abort() {
      stopAudio();
      if (active) {
        const session = active;
        active = null;
        session.resolve();
      }
    },

    get speaking() {
      return Boolean(active && (active.playing || active.queue.size));
    },
  };
}

if (typeof module !== 'undefined' && module.exports) {
  module.exports = { createSpeechPlayer };
}

/**
 * AudioWorklet que va pasando el microfono en crudo al hilo principal.
 *
 * El unico trabajo real que hace aqui dentro es AGRUPAR: el motor de audio
 * llama a `process()` cada 128 muestras (~2.7 ms a 48 kHz), y mandar un
 * postMessage cada 2.7 ms serian ~375 mensajes por segundo para siempre. Se
 * acumulan en bloques de 1024 muestras (~21 ms) y se manda uno cada vez: 47
 * mensajes por segundo, resolucion mas que suficiente para el VAD.
 *
 * ⚠️ Vive en su propio fichero porque `audioWorklet.addModule()` exige una URL
 * — no se puede declarar en linea dentro de bubble.js.
 */

const BLOCK = 1024;

class CaptureProcessor extends AudioWorkletProcessor {
  constructor() {
    super();
    this.block = new Float32Array(BLOCK);
    this.filled = 0;
  }

  process(inputs) {
    const channel = inputs[0] && inputs[0][0];
    // Sin entrada todavia (o pista silenciada): devolver true mantiene el nodo
    // vivo. Devolver false lo apagaria PARA SIEMPRE y la burbuja se quedaria
    // sorda sin ningun error visible.
    if (!channel) return true;

    for (let i = 0; i < channel.length; i++) {
      this.block[this.filled++] = channel[i];
      if (this.filled === BLOCK) {
        // slice() y no el buffer directo: se transfiere una copia, si no el
        // hilo principal leeria memoria que este nodo esta reescribiendo.
        this.port.postMessage(this.block.slice(0));
        this.filled = 0;
      }
    }
    return true;
  }
}

registerProcessor('hermes-capture', CaptureProcessor);

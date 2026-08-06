'use strict';
/**
 * Cliente HTTP de Hermes + proxy de voz.
 *
 * Sin dependencias de Electron a proposito: asi se puede ejercitar con Node
 * puro desde `test/smoke.js` contra el tunel real, sin abrir la interfaz.
 * `src/main.js` es solo el cableado de IPC alrededor de este modulo.
 */
const http = require('http');

/** Peticion HTTP contra el extremo local del tunel (127.0.0.1). */
function request({ port, pathname, method = 'GET', headers = {}, body = null, timeoutMs = 30000, raw = false }) {
  return new Promise((resolve, reject) => {
    const req = http.request({ host: '127.0.0.1', port, path: pathname, method, headers }, (res) => {
      const chunks = [];
      res.on('data', (c) => chunks.push(c));
      res.on('end', () => {
        const buf = Buffer.concat(chunks);
        resolve({ status: res.statusCode, headers: res.headers, body: raw ? buf : buf.toString('utf8') });
      });
    });
    req.setTimeout(timeoutMs, () => req.destroy(new Error(`timeout tras ${timeoutMs}ms`)));
    req.on('error', reject);
    if (body) req.write(body);
    req.end();
  });
}

/**
 * Trocea un flujo SSE en eventos `{event, data}`.
 *
 * Los eventos se separan por linea en blanco, pero un chunk TCP puede partir
 * uno por la mitad — de ahi el buffer interno. Devuelve una funcion `push`
 * que se alimenta con cada trozo de texto recibido.
 */
function createSseParser(onEvent) {
  let buf = '';
  return function push(chunk) {
    buf += chunk;
    let idx;
    while ((idx = buf.indexOf('\n\n')) !== -1) {
      const rawEvent = buf.slice(0, idx);
      buf = buf.slice(idx + 2);

      let event = 'message';
      const dataLines = [];
      for (const line of rawEvent.split('\n')) {
        if (line.startsWith('event:')) event = line.slice(6).trim();
        else if (line.startsWith('data:')) dataLines.push(line.slice(5).trim());
      }
      if (!dataLines.length) continue;
      try {
        onEvent(event, JSON.parse(dataLines.join('\n')));
      } catch {
        /* evento no-JSON: se ignora */
      }
    }
  };
}

class HermesClient {
  constructor({ apiPort, voicePort, apiKey }) {
    this.apiPort = apiPort;
    this.voicePort = voicePort;
    this.apiKey = apiKey;
  }

  _headers(extra = {}) {
    return Object.assign({ Authorization: `Bearer ${this.apiKey}` }, extra);
  }

  // Timeout corto a proposito para los sondeos del tunel. Si un puerto local
  // esta OCUPADO pero no responde (p.ej. un ssh que bindeo a medias, o un
  // proceso ajeno), el TCP connect tiene exito y la peticion se queda esperando
  // hasta agotar el timeout. Con 5 s x 24 intentos eso son ~2 minutos de
  // "Abriendo tunel..." sin un solo mensaje. Con 2 s el fallo se ve enseguida.
  async health(timeoutMs = 2000) {
    const res = await request({ port: this.apiPort, pathname: '/health', timeoutMs });
    if (res.status !== 200) throw new Error(`health HTTP ${res.status}`);
    return JSON.parse(res.body);
  }

  async voiceHealth(timeoutMs = 2000) {
    const res = await request({ port: this.voicePort, pathname: '/health', timeoutMs });
    if (res.status !== 200) throw new Error(`voice health HTTP ${res.status}`);
    return JSON.parse(res.body);
  }

  async _postSession(title) {
    const payload = JSON.stringify(title === null ? {} : { title });
    const res = await request({
      port: this.apiPort,
      pathname: '/api/sessions',
      method: 'POST',
      headers: this._headers({ 'Content-Type': 'application/json', 'Content-Length': Buffer.byteLength(payload) }),
      body: payload,
      timeoutMs: 20000,
    });
    if (res.status !== 201) throw new Error(`crear sesion HTTP ${res.status}: ${res.body.slice(0, 300)}`);
    return JSON.parse(res.body).session;
  }

  /**
   * Crea una sesion nueva.
   *
   * ⚠️ Hermes exige que el titulo sea UNICO en toda la base de sesiones (si se
   * repite responde `400 invalid_title` y borra la sesion recien creada). Como
   * los titulos viven para siempre en `state.db`, un titulo fijo como
   * "Escritorio" solo funciona la primera vez de la vida del VPS. De ahi la
   * marca de tiempo, y el reintento con sufijo por si dos sesiones caen en el
   * mismo segundo.
   */
  async createSession(baseTitle = 'Escritorio') {
    const d = new Date();
    const p = (n, w = 2) => String(n).padStart(w, '0');
    const stamp =
      `${d.getFullYear()}-${p(d.getMonth() + 1)}-${p(d.getDate())} ` +
      `${p(d.getHours())}:${p(d.getMinutes())}:${p(d.getSeconds())}`;

    for (let attempt = 0; attempt < 3; attempt++) {
      const suffix = attempt === 0 ? '' : ` (${Math.random().toString(16).slice(2, 6)})`;
      try {
        return await this._postSession(`${baseTitle} ${stamp}${suffix}`);
      } catch (err) {
        if (!/invalid_title/.test(err.message)) throw err;
      }
    }
    // Ultimo recurso: sin titulo. Hermes lo acepta y la sesion queda sin nombre,
    // que es mucho mejor que dejar al señor sin poder abrir una conversacion.
    return await this._postSession(null);
  }

  /**
   * Turno de chat con streaming.
   * `handlers.onDelta(text)` y `handlers.onTool(name)` se llaman en vivo.
   * Resuelve con el texto final del asistente.
   */
  streamChat(sessionId, message, handlers = {}) {
    const { onDelta = () => {}, onTool = () => {} } = handlers;
    const payload = JSON.stringify({ message });

    return new Promise((resolve, reject) => {
      let finalText = '';
      let settled = false;
      const settle = (fn, arg) => {
        if (settled) return;
        settled = true;
        fn(arg);
      };

      const parser = createSseParser((event, data) => {
        switch (event) {
          case 'assistant.delta':
            finalText += data.delta || '';
            onDelta(data.delta || '');
            break;
          case 'tool.progress':
            // `_thinking` es razonamiento del modelo, no una herramienta real.
            if (data.tool_name && data.tool_name !== '_thinking') onTool(data.tool_name);
            break;
          case 'assistant.completed':
            if (typeof data.content === 'string' && data.content) finalText = data.content;
            break;
          case 'error':
            settle(reject, new Error(data.message || data.error || 'error del servidor'));
            break;
          case 'done':
            settle(resolve, finalText);
            break;
        }
      });

      const req = http.request(
        {
          host: '127.0.0.1',
          port: this.apiPort,
          path: `/api/sessions/${encodeURIComponent(sessionId)}/chat/stream`,
          method: 'POST',
          headers: this._headers({
            'Content-Type': 'application/json',
            Accept: 'text/event-stream',
            'Content-Length': Buffer.byteLength(payload),
          }),
        },
        (res) => {
          if (res.statusCode !== 200) {
            const chunks = [];
            res.on('data', (c) => chunks.push(c));
            res.on('end', () =>
              settle(reject, new Error(`HTTP ${res.statusCode}: ${Buffer.concat(chunks).toString('utf8').slice(0, 400)}`))
            );
            return;
          }
          res.setEncoding('utf8');
          res.on('data', parser);
          res.on('end', () => settle(resolve, finalText));
        }
      );

      req.setTimeout(300000, () => req.destroy(new Error('timeout de 5 min en el chat')));
      req.on('error', (err) => settle(reject, err));
      req.write(payload);
      req.end();
    });
  }

  /** Transcribe audio con el mismo Whisper que usa Telegram. */
  async transcribe(audioBuffer, mimeType = 'audio/webm') {
    // La extension importa: el proxy de voz deduce el Content-Type del nombre
    // del fichero. La burbuja manda WAV (PCM crudo con pre-roll, ver pcm.js) y
    // push-to-talk manda webm; con la extension equivocada Whisper rechaza el
    // audio o lo interpreta como ruido.
    const ext = mimeType.includes('wav')
      ? 'wav'
      : mimeType.includes('ogg')
        ? 'ogg'
        : mimeType.includes('mpeg')
          ? 'mp3'
          : 'webm';
    const boundary = `----hermes${Date.now().toString(16)}`;
    const head = Buffer.from(
      `--${boundary}\r\nContent-Disposition: form-data; name="file"; filename="audio.${ext}"\r\n` +
        `Content-Type: ${mimeType}\r\n\r\n`,
      'utf8'
    );
    const tail = Buffer.from(`\r\n--${boundary}--\r\n`, 'utf8');
    const body = Buffer.concat([head, Buffer.from(audioBuffer), tail]);

    const res = await request({
      port: this.voicePort,
      pathname: '/stt',
      method: 'POST',
      headers: this._headers({
        'Content-Type': `multipart/form-data; boundary=${boundary}`,
        'Content-Length': body.length,
      }),
      body,
      timeoutMs: 190000,
    });
    if (res.status !== 200) throw new Error(`STT HTTP ${res.status}: ${res.body.slice(0, 300)}`);
    return JSON.parse(res.body).text || '';
  }

  /** Sintetiza con el mismo Grok TTS (voz leo) que usa Telegram. */
  async synthesize(text) {
    const payload = JSON.stringify({ text });
    const res = await request({
      port: this.voicePort,
      pathname: '/tts',
      method: 'POST',
      headers: this._headers({ 'Content-Type': 'application/json', 'Content-Length': Buffer.byteLength(payload) }),
      body: payload,
      timeoutMs: 130000,
      raw: true,
    });
    if (res.status !== 200) {
      throw new Error(`TTS HTTP ${res.status}: ${res.body.toString('utf8').slice(0, 300)}`);
    }
    return res.body;
  }
}

module.exports = { HermesClient, request, createSseParser };

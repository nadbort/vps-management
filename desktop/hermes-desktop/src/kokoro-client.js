'use strict';
/**
 * Cliente del sidecar local de Kokoro (el de `soniox-translation-demo`).
 *
 * Por que TTS local solo en la app de escritorio:
 *   - Coste cero por caracter → se pueden leer respuestas largas COMPLETAS,
 *     sin el pre-pass de condensacion que Grok necesitaba para no dispararse
 *     en factura (ver docker/apps/hermes-agent/README.md § condensar).
 *   - Latencia medida: 0.38 s en caliente contra 2.8 s de Grok por el tunel.
 *     670 caracteres → 37.8 s de audio en 1.3 s (29x tiempo real).
 *   - Telegram NO se toca: sigue con Grok en el VPS, porque ahi no hay GPU.
 *
 * El primer /synthesize arranca el worker de Kokoro y carga el modelo en la
 * GPU: ~30 s. De ahi el precalentado al conectar (ver `warmUp`).
 *
 * Sin dependencias de Electron: se puede ejercitar con Node puro.
 */
const http = require('http');

const DEFAULT_URL = 'http://127.0.0.1:18765';

// Voz masculina en espanol: encaja con la persona de mayordomo de SOUL.md, y
// es la misma que ya se uso con Kokoro en Telegram antes de migrar a Grok.
const DEFAULT_VOICE = 'em_alex';

function parseUrl(base) {
  const u = new URL(base);
  return { host: u.hostname, port: Number(u.port) || 80 };
}

function request({ base, pathname, method = 'GET', body = null, timeoutMs = 30000, raw = false }) {
  const { host, port } = parseUrl(base);
  return new Promise((resolve, reject) => {
    const headers = {};
    if (body) {
      headers['Content-Type'] = 'application/json';
      headers['Content-Length'] = Buffer.byteLength(body);
    }
    const req = http.request({ host, port, path: pathname, method, headers }, (res) => {
      const chunks = [];
      res.on('data', (c) => chunks.push(c));
      res.on('end', () => {
        const buf = Buffer.concat(chunks);
        resolve({ status: res.statusCode, body: raw ? buf : buf.toString('utf8') });
      });
    });
    req.setTimeout(timeoutMs, () => req.destroy(new Error(`timeout tras ${timeoutMs}ms`)));
    req.on('error', reject);
    if (body) req.write(body);
    req.end();
  });
}

class KokoroClient {
  constructor({ baseUrl = DEFAULT_URL, voice = DEFAULT_VOICE } = {}) {
    this.baseUrl = baseUrl;
    this.voice = voice;
  }

  /** ¿Esta el sidecar levantado y con los modelos listos? */
  async isReady(timeoutMs = 1500) {
    try {
      const res = await request({ base: this.baseUrl, pathname: '/health', timeoutMs });
      if (res.status !== 200) return false;
      return JSON.parse(res.body).status === 'ready';
    } catch {
      return false;
    }
  }

  /**
   * Sintetiza y devuelve un WAV.
   *
   * `timeoutMs` alto a proposito: si el worker de Kokoro no esta caliente,
   * esta llamada carga el modelo en la GPU y tarda ~30 s. Con el precalentado
   * eso solo puede pasar en la primera sintesis de la sesion.
   */
  async synthesize(text, { timeoutMs = 120000 } = {}) {
    const payload = JSON.stringify({ text, voice: this.voice });
    const res = await request({
      base: this.baseUrl,
      pathname: '/synthesize',
      method: 'POST',
      body: payload,
      timeoutMs,
      raw: true,
    });
    if (res.status !== 200) {
      throw new Error(`Kokoro HTTP ${res.status}: ${res.body.toString('utf8').slice(0, 300)}`);
    }
    return res.body; // WAV a 24 kHz
  }

  /**
   * Fuerza la carga del modelo con una frase minima, para que la primera
   * respuesta de verdad no pague los ~30 s de arranque.
   */
  async warmUp() {
    await this.synthesize('Listo.', { timeoutMs: 180000 });
  }
}

module.exports = { KokoroClient, DEFAULT_URL, DEFAULT_VOICE };

'use strict';
/**
 * Arranque y ciclo de vida del sidecar local de Kokoro
 * (`C:\soniox-translation-demo\desktop-app-local-ai\local-ai-server\server.py`).
 *
 * ⚠️ Este modulo NUNCA escribe ni modifica nada dentro de esa carpeta — es un
 * proyecto aparte, independiente, que aqui solo se INVOCA desde fuera
 * (`spawn python server.py`), exactamente como la propia app de soniox lanza
 * su propio sidecar (ver su `main.js` → `startLocalAiSidecar()`). Si algun dia
 * ese proyecto cambia de sitio o de nombre, lo unico que hay que tocar aqui es
 * la ruta en `config.kokoroServerScript` — nunca el codigo de alla.
 *
 * Mismo patron que `tunnel.js`: sin dependencias de Electron (probable con
 * Node puro), nunca rechaza `start()`, y detecta si el sidecar ya estaba
 * corriendo (p.ej. porque el señor tambien tiene abierta la app de doblaje)
 * para no lanzar una segunda instancia ni matarsela al cerrar Hermes.
 */
const { spawn } = require('child_process');
const path = require('path');

class KokoroSidecar {
  /**
   * @param {object} opts
   * @param {string}   opts.serverScript  ruta absoluta a server.py
   * @param {number}   opts.port          puerto que debe escuchar (LOCAL_AI_PORT)
   * @param {function} opts.probe         async () => bool — ¿responde ya /health?
   * @param {function} opts.onState       (state, detail) => void
   * @param {function} [opts.log]
   */
  constructor({ serverScript, port, probe, onState, log = () => {} }) {
    this.serverScript = serverScript;
    this.port = port;
    this.probe = probe;
    this.onState = onState;
    this.log = log;

    this.proc = null;
    this.state = 'down';
    this.isOurs = false;
  }

  _setState(state, detail = '') {
    this.state = state;
    this.log(`[kokoro-sidecar] estado -> ${state}${detail ? ` (${detail})` : ''}`);
    this.onState(state, detail);
  }

  /**
   * Arranca (o reutiliza) el sidecar.
   *
   * ⚠️ NUNCA rechaza: igual que `Tunnel.start()`, se llama sin `await` desde
   * `main.js` (el estado llega por `onState`), asi que una excepcion aqui
   * quedaria como una promesa rechazada sin manejar.
   */
  async start() {
    try {
      if (this.proc) {
        this.log('[kokoro-sidecar] ya hay un proceso propio corriendo; no hago nada');
        return;
      }
      this._setState('starting');

      this.log('[kokoro-sidecar] sondeando si ya hay un servidor en el puerto...');
      let reusable = false;
      try {
        reusable = await this.probe();
      } catch (err) {
        this.log(`[kokoro-sidecar] el sondeo fallo (se ignora): ${err.message}`);
      }
      if (reusable) {
        this.isOurs = false;
        this._setState('up', 'Se reutilizó un servidor de Kokoro que ya estaba corriendo.');
        return;
      }

      const cwd = path.dirname(this.serverScript);
      this.log(`[kokoro-sidecar] lanzando: python "${this.serverScript}" (cwd=${cwd})`);
      const proc = spawn('python', [this.serverScript], {
        cwd,
        env: { ...process.env, LOCAL_AI_PORT: String(this.port) },
        windowsHide: true,
      });
      this.proc = proc;
      this.isOurs = true;

      proc.stdout.on('data', (d) => this.log(`[kokoro-sidecar] ${d.toString().trimEnd()}`));
      proc.stderr.on('data', (d) => this.log(`[kokoro-sidecar] ${d.toString().trimEnd()}`));

      proc.on('error', (err) => {
        this.proc = null;
        this._setState(
          'error',
          `No se pudo lanzar "python": ${err.message}. ¿Está python en el PATH?`
        );
      });

      proc.on('exit', (code) => {
        this.log(`[kokoro-sidecar] python salió con código ${code}`);
        const eraNuestro = this.proc !== null;
        this.proc = null;
        if (eraNuestro && (this.state === 'starting' || this.state === 'up')) {
          this._setState(
            'error',
            `El servidor de Kokoro terminó (código ${code}). La causa exacta está ` +
              `en las líneas [kokoro-sidecar] justo arriba en la consola — suele ser ` +
              `una ruta equivocada o una dependencia de Python faltante (torch, kokoro).`
          );
        }
      });

      // El primer arranque importa torch/kokoro antes de que uvicorn conteste
      // /health — puede tardar. 60 intentos x 1 s cubre un import en frío.
      try {
        await this._waitUntilUp(60, 1000);
        this._setState('up');
      } catch {
        this._setState(
          'error',
          'El servidor de Kokoro no respondió a tiempo. Revise las líneas [kokoro-sidecar] de la consola.'
        );
      }
    } catch (err) {
      this._setState('error', `Fallo inesperado al iniciar Kokoro: ${err && err.message}`);
    }
  }

  async _waitUntilUp(attempts, delayMs) {
    for (let i = 0; i < attempts; i++) {
      if (!this.proc && i > 0) throw new Error('el proceso murió durante el arranque');
      let ok = false;
      try {
        ok = await this.probe();
      } catch {
        ok = false;
      }
      if (ok) {
        this.log(`[kokoro-sidecar] servidor activo tras ${i + 1} intento(s)`);
        return true;
      }
      await new Promise((r) => setTimeout(r, delayMs));
    }
    throw new Error('timeout');
  }

  stop() {
    this._setState('down');
    if (this.proc) {
      // Solo lo matamos si lo lanzamos nosotros — si era un sidecar ajeno
      // (p.ej. de la propia app de soniox), lo dejamos vivir.
      if (this.isOurs) this.proc.kill();
      this.proc = null;
    }
    this.isOurs = false;
  }
}

module.exports = { KokoroSidecar };

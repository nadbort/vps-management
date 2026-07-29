'use strict';
/**
 * Gestion del tunel SSH.
 *
 * Sin dependencias de Electron a proposito (mismo criterio que
 * `hermes-client.js`): asi se puede reproducir y depurar el arranque del tunel
 * con Node puro, sin abrir la interfaz. La primera version de esto vivia dentro
 * de `main.js` y era imposible de diagnosticar cuando se colgaba.
 */
const { spawn } = require('child_process');

class Tunnel {
  /**
   * @param {object} opts
   * @param {string}   opts.sshHost      alias de ~/.ssh/config
   * @param {number[]} opts.forwards     [[localPort, remotePort], ...]
   * @param {function} opts.probe        async () => bool — ¿hay ya tunel usable?
   * @param {function} opts.onState      (state, detail) => void
   * @param {function} [opts.log]        (...args) => void
   */
  constructor({ sshHost, forwards, probe, onState, log = () => {} }) {
    this.sshHost = sshHost;
    this.forwards = forwards;
    this.probe = probe;
    this.onState = onState;
    this.log = log;

    this.proc = null;
    this.state = 'down';
    this.isOurs = false;
  }

  _setState(state, detail = '') {
    this.state = state;
    this.log(`[tunnel] estado -> ${state}${detail ? ` (${detail})` : ''}`);
    this.onState(state, detail);
  }

  /**
   * Arranca (o reutiliza) el tunel.
   *
   * ⚠️ NUNCA debe rechazar: quien la llama lo hace sin `await` (el resultado se
   * comunica por `onState`), asi que una excepcion aqui seria una promesa
   * rechazada sin manejar y la interfaz se quedaria colgada en "Abriendo
   * tunel..." para siempre, sin ningun error visible. Todo va envuelto.
   */
  async start() {
    try {
      if (this.proc) {
        this.log('[tunnel] ya hay un proceso ssh nuestro; no hago nada');
        return;
      }
      this._setState('starting');

      this.log('[tunnel] sondeando si ya hay tunel usable...');
      let reusable = false;
      try {
        reusable = await this.probe();
      } catch (err) {
        this.log(`[tunnel] el sondeo fallo (se ignora): ${err.message}`);
      }
      if (reusable) {
        this.isOurs = false;
        this._setState('up', 'Se reutilizo un tunel que ya estaba abierto.');
        return;
      }

      const args = [
        '-N',
        '-o', 'ExitOnForwardFailure=yes',
        '-o', 'ServerAliveInterval=15',
        '-o', 'ServerAliveCountMax=2',
        '-o', 'BatchMode=yes',
      ];
      for (const [local, remote] of this.forwards) {
        args.push('-L', `${local}:127.0.0.1:${remote}`);
      }
      args.push(this.sshHost);

      this.log(`[tunnel] lanzando: ssh ${args.join(' ')}`);
      const proc = spawn('ssh', args, { windowsHide: true });
      this.proc = proc;
      this.isOurs = true;

      let stderrBuf = '';
      // ⚠️ `ExitOnForwardFailure=yes` NO garantiza que ssh muera: si consigue
      // bindear alguno de los forwards (p.ej. la variante IPv6, o el segundo
      // puerto) se queda vivo pese a haber fallado el que importa. Sin este
      // detector, el sondeo seguia ~1-2 minutos contra un puerto muerto sin
      // decir nada, y la interfaz parecia colgada para siempre. Cuando ssh ya
      // ha dicho por stderr que no puede, no hay nada que esperar.
      this.fatalStderr = null;
      const FATAL = /address already in use|permission denied|publickey|could not request local forwarding|connection refused|could not resolve hostname/i;

      proc.stderr.on('data', (d) => {
        const text = d.toString();
        stderrBuf = (stderrBuf + text).slice(-4000);
        this.log(`[tunnel] ssh stderr: ${text.trim()}`);
        if (!this.fatalStderr && FATAL.test(text)) {
          this.fatalStderr = stderrBuf;
          this.log('[tunnel] stderr fatal detectado: abandono el sondeo de inmediato');
        }
      });

      proc.on('error', (err) => {
        this.proc = null;
        this._setState('error', `No se pudo lanzar ssh: ${err.message}`);
      });

      proc.on('exit', (code) => {
        this.log(`[tunnel] ssh salio con codigo ${code}`);
        this.proc = null;
        if (this.state !== 'down' && this.state !== 'up') {
          this._setState('error', explainFailure(stderrBuf, this.sshHost, this.forwards, `ssh termino con codigo ${code}`));
        } else if (this.state === 'up') {
          this._setState('error', 'Se perdio la conexion con el VPS.');
        }
      });

      // `ssh -N` no avisa cuando el forward esta listo: hay que sondear.
      try {
        await this._waitUntilUsable(24, 500);
        this._setState('up');
      } catch {
        this._setState('error', explainFailure(stderrBuf, this.sshHost, this.forwards, 'El tunel no respondio a tiempo.'));
      }
    } catch (err) {
      // Red de seguridad: cualquier fallo inesperado se comunica, no se traga.
      this._setState('error', `Fallo inesperado al abrir el tunel: ${err && err.message}`);
    }
  }

  async _waitUntilUsable(attempts, delayMs) {
    for (let i = 0; i < attempts; i++) {
      // ssh ya dijo que no puede: no tiene sentido seguir esperando.
      if (this.fatalStderr) throw new Error('ssh reporto un fallo irrecuperable');
      // Si ssh ya murio, tampoco.
      if (!this.proc && i > 0) throw new Error('ssh murio durante el arranque');
      let ok = false;
      try {
        ok = await this.probe();
      } catch {
        ok = false;
      }
      if (ok) {
        this.log(`[tunnel] usable tras ${i + 1} intento(s)`);
        return true;
      }
      await new Promise((r) => setTimeout(r, delayMs));
    }
    throw new Error('timeout');
  }

  stop() {
    this._setState('down');
    if (this.proc) {
      if (this.isOurs) this.proc.kill();
      this.proc = null;
    }
    this.isOurs = false;
  }
}

/** Traduce el stderr de ssh a algo accionable. */
function explainFailure(stderrBuf, sshHost, forwards, fallback) {
  const raw = (stderrBuf || '').trim();
  const ports = forwards.map(([l]) => l).join('/');
  if (/address already in use/i.test(raw)) {
    return (
      `Los puertos ${ports} estan ocupados por otro proceso que NO es un tunel ` +
      `valido hacia el VPS.\n\nPara ver quien los tiene, en PowerShell:\n` +
      `  Get-NetTCPConnection -LocalPort ${forwards[0][0]} -State Listen | Select-Object OwningProcess\n` +
      `  Stop-Process -Id <PID>\n\n` +
      `Suele ser un ssh huerfano de un cierre anormal de esta app.`
    );
  }
  if (/permission denied|publickey/i.test(raw)) {
    return `El VPS rechazo la llave SSH. Comprueba que \`ssh ${sshHost}\` funciona desde la terminal.\n\n${raw}`;
  }
  return raw || fallback;
}

module.exports = { Tunnel, explainFailure };

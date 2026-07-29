'use strict';
/**
 * Lanzador de la app.
 *
 * Existe por un motivo concreto: los terminales integrados de VSCode (y de
 * cualquier editor que sea a su vez Electron) exportan `ELECTRON_RUN_AS_NODE=1`
 * a los procesos hijos. Con esa variable puesta, el binario de Electron arranca
 * como Node puro: `process.type` queda undefined y `require('electron')`
 * devuelve la RUTA del ejecutable en vez de la API, asi que `app` es undefined
 * y la app revienta en la primera linea con un TypeError desconcertante.
 *
 * Aqui se limpia la variable antes de lanzar Electron de verdad.
 */
const { spawn } = require('child_process');
const path = require('path');

// Ejecutado por Node, `require('electron')` devuelve la ruta del binario.
const electronPath = require('electron');

const env = { ...process.env };
delete env.ELECTRON_RUN_AS_NODE;

const appRoot = path.resolve(__dirname, '..');
const child = spawn(electronPath, [appRoot, ...process.argv.slice(2)], {
  stdio: 'inherit',
  env,
});

child.on('close', (code) => process.exit(code ?? 0));
child.on('error', (err) => {
  console.error('No se pudo lanzar Electron:', err.message);
  process.exit(1);
});

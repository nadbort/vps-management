// ============================================================================
// deploy.mjs — un solo comando: sync-master (valida) → empaqueta → sube al VPS
//               → docker compose up -d --build.
// Requisitos: `tar` y `ssh` en el PATH (Windows 11 y Git Bash los incluyen).
// Config en app/.env: DEPLOY_SSH_HOST, DEPLOY_REMOTE_DIR (ver .env.example).
//
// IMPORTANTE (pasos manuales previos, una sola vez):
//   1. DNS: registro A  inapps.testingnad.space → 178.104.225.166
//   2. Nginx Proxy Manager (http://178.104.225.166:81): Proxy Host
//      inapps.testingnad.space → http://inapps-builder:80, SSL Let's Encrypt.
// ============================================================================
import { spawn } from 'node:child_process'
import fs from 'node:fs'
import path from 'node:path'
import { fileURLToPath } from 'node:url'

const SCRIPT_DIR = path.dirname(fileURLToPath(import.meta.url))
const APP_DIR = path.resolve(SCRIPT_DIR, '..')
const CTX_DIR = path.resolve(APP_DIR, '..') // docker/apps/inapps-builder

// .env
for (const line of fs.existsSync(path.join(APP_DIR, '.env'))
  ? fs.readFileSync(path.join(APP_DIR, '.env'), 'utf8').split(/\r?\n/)
  : []) {
  const m = line.match(/^\s*([A-Z_]+)\s*=\s*(.*)\s*$/)
  if (m && !process.env[m[1]]) process.env[m[1]] = m[2].replace(/^["']|["']$/g, '')
}
const HOST = process.env.DEPLOY_SSH_HOST || 'hetzner-vps'
const REMOTE = process.env.DEPLOY_REMOTE_DIR || '/root/inapps-builder-docker'

function run(cmd, args, opts = {}) {
  return new Promise((resolve, reject) => {
    const p = spawn(cmd, args, { stdio: 'inherit', ...opts })
    p.on('error', reject)
    p.on('close', (code) => (code === 0 ? resolve() : reject(new Error(`${cmd} salió con código ${code}`))))
  })
}

async function main() {
  // 1. Sincronizar + validar contrato (aborta el deploy si algo se rompió).
  console.log('▶ 1/3  sync-master (valida contrato con INAPP-MASTER)')
  await run(process.execPath, [path.join(SCRIPT_DIR, 'sync-master.mjs')])

  // 2. Empaquetar el contexto (sin node_modules/dist) y descomprimir en el VPS.
  console.log(`▶ 2/3  subiendo a ${HOST}:${REMOTE}`)
  await new Promise((resolve, reject) => {
    const tar = spawn('tar', [
      'czf', '-',
      '-C', CTX_DIR,
      '--exclude=app/node_modules',
      '--exclude=app/dist',
      '--exclude=.env',
      '.',
    ])
    const ssh = spawn('ssh', [HOST, `mkdir -p ${REMOTE} && tar xzf - -C ${REMOTE}`], {
      stdio: ['pipe', 'inherit', 'inherit'],
    })
    tar.on('error', reject)
    ssh.on('error', reject)
    tar.stdout.pipe(ssh.stdin)
    ssh.on('close', (code) => (code === 0 ? resolve() : reject(new Error(`ssh/tar código ${code}`))))
  })

  // 3. Construir y levantar en el VPS.
  console.log('▶ 3/3  docker compose up -d --build')
  await run('ssh', [HOST, `cd ${REMOTE} && docker compose up -d --build`])

  console.log('\n✓ Deploy completo. Verifica https://inapps.testingnad.space')
  console.log('  (si es la primera vez, crea el DNS y el Proxy Host en NPM — ver cabecera de este script)')
}

main().catch((e) => {
  console.error('\n✗ Deploy abortado:', e.message)
  process.exit(1)
})

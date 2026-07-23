// ============================================================================
// sync-master.mjs — Sincroniza INAPP-MASTER → assets del builder (opción A)
// ----------------------------------------------------------------------------
// 1. Copia el <style> del master → assets/master.css
// 2. Extrae y tokeniza el script del raspable → assets/scratch.template.js
// 3. Copia los 9 fragmentos (headers/deals) → assets/fragments/*.html
// 4. VALIDA el contrato (manifests.js): cada selector debe resolver a 1 nodo,
//    los temas y variables CSS deben existir, y todos los tokens del script
//    deben haberse inyectado. Si algo falla → aborta SIN escribir nada, y la
//    app conserva la última versión buena.
// 5. Escribe assets/master.meta.json (hash + temas detectados + fecha).
//
// Uso: node scripts/sync-master.mjs   (corre solo con `npm run dev/build/deploy`)
// ============================================================================

import fs from 'node:fs'
import path from 'node:path'
import crypto from 'node:crypto'
import { fileURLToPath } from 'node:url'
import { parse } from 'node-html-parser'
import { COMPONENTS } from '../src/template/manifests.js'
import { flattenSelectors, RULETA_CORE_CLASSES, RULETA_CORE_IDS } from '../src/types/ruleta/manifest.js'

const SCRIPT_DIR = path.dirname(fileURLToPath(import.meta.url))
const APP_DIR = path.resolve(SCRIPT_DIR, '..')
const ASSETS_DIR = path.join(APP_DIR, 'src', 'template', 'assets')
const FRAGMENTS_DIR = path.join(ASSETS_DIR, 'fragments')

const RED = '\x1b[31m', GREEN = '\x1b[32m', YELLOW = '\x1b[33m', DIM = '\x1b[2m', RESET = '\x1b[0m'
const errors = []
const fail = (msg) => errors.push(msg)

// --- Resolver ruta del master (.env → variable de entorno → default) --------
function loadEnv() {
  const envPath = path.join(APP_DIR, '.env')
  if (fs.existsSync(envPath)) {
    for (const line of fs.readFileSync(envPath, 'utf8').split(/\r?\n/)) {
      const m = line.match(/^\s*([A-Z_]+)\s*=\s*(.*)\s*$/)
      if (m && !process.env[m[1]]) process.env[m[1]] = m[2].replace(/^["']|["']$/g, '')
    }
  }
}
loadEnv()

const MASTER_PATH = process.env.INAPP_MASTER_PATH || 'C:\\DIEGO\\Rappi\\INAPP-MASTER'
const MASTER_HTML = path.join(MASTER_PATH, 'inappMaster.html')

console.log(`${DIM}sync-master${RESET} · master: ${MASTER_PATH}`)

if (!fs.existsSync(MASTER_HTML)) {
  console.error(`${RED}✗ No se encontró inappMaster.html en ${MASTER_PATH}${RESET}`)
  console.error(`  Configura INAPP_MASTER_PATH en app/.env (ver .env.example).`)
  process.exit(1)
}

const html = fs.readFileSync(MASTER_HTML, 'utf8')

// --- 1. CSS -----------------------------------------------------------------
const styleMatch = html.match(/<style>([\s\S]*?)<\/style>/i)
let masterCss = ''
if (!styleMatch) {
  fail('No se encontró el bloque <style> en inappMaster.html')
} else {
  masterCss = styleMatch[1]
}

// --- Temas detectados dinámicamente en el CSS -------------------------------
const themes = [...new Set([...masterCss.matchAll(/\[data-theme="([^"]+)"\]/g)].map((m) => m[1]))]
if (themes.length === 0) fail('No se detectó ningún [data-theme="…"] en el CSS')
for (const cssVar of ['--bg-inapp', '--color-texto', '--color-destacado', '--subtono-1']) {
  if (!masterCss.includes(cssVar)) fail(`Falta la variable CSS ${cssVar} en el master (¿renombrada?)`)
}
// Clases núcleo que la estructura del builder da por sentadas:
for (const cls of [
  'contenedorinapp-flex', 'contenedor-padding-centrado', 'scratch-card-container', 'prize-layer',
  'atomo-caja-cta', 'cta-base', 'text-legal',
  'contenedor-tag-flotante', 'tag-flotante-slot', 'con-padding-top', 'con-padding-bottom',
  ...RULETA_CORE_CLASSES,
]) {
  if (!masterCss.includes(cls)) fail(`Falta la clase .${cls} en el CSS del master`)
}

// --- 2. Script del raspable (tokenizado) ------------------------------------
// El primer <script> del cuerpo contiene el raspable y, tras el marcador
// "/*SCRIPT RULETA*/", el código de la ruleta (que no aplica a Raspa y Gana).
let scratchTemplate = ''
const scriptBlocks = [...html.matchAll(/<script>([\s\S]*?)<\/script>/gi)].map((m) => m[1])
const scratchRaw = scriptBlocks.find((s) => s.includes("getElementById('scratch-canvas')"))
if (!scratchRaw) {
  fail('No se encontró el <script> del raspable (getElementById(\'scratch-canvas\'))')
} else {
  let s = scratchRaw.split('/*SCRIPT RULETA*/')[0]
  const tokens = [
    { name: '__SCRATCH_COVER__', re: /(scratchImage\.src\s*=\s*')[^']*(')/, sub: `$1__SCRATCH_COVER__$2` },
    { name: '__REVEAL_THRESHOLD__', re: /(getRevealedPercentage\(\)\s*>\s*)\d+/, sub: `$1__REVEAL_THRESHOLD__` },
    { name: '__AUTO_REVEAL_MS__', re: /(\}\s*,\s*)3000(\s*\))/, sub: `$1__AUTO_REVEAL_MS__$2` },
    {
      name: '__BRAZE_EVENT__',
      re: /(logCustomEvent\(\s*')[^']*(',\s*\{\s*nombre_campaña:\s*')[^']*('\s*\}\s*\))/,
      sub: `$1__BRAZE_EVENT__$2__BRAZE_CAMPAIGN__$3`,
    },
  ]
  for (const t of tokens) {
    if (!t.re.test(s)) {
      fail(`El script del raspable ya no coincide con el patrón de "${t.name}" (¿cambió la lógica en el master?)`)
    } else {
      s = s.replace(t.re, t.sub)
    }
  }
  scratchTemplate = s.trim()
}

// --- 2b. Script de la ruleta (sin tokens: no depende de config dinámica) ----
let ruletaScript = ''
if (scratchRaw) {
  const parts = scratchRaw.split('/*SCRIPT RULETA*/')
  if (parts.length < 2) {
    fail('No se encontró el marcador "/*SCRIPT RULETA*/" — no se puede separar el script de la ruleta')
  } else {
    ruletaScript = parts[1].trim()
    if (!/function\s+girarRuleta\s*\(/.test(ruletaScript)) {
      fail('El script tras "/*SCRIPT RULETA*/" ya no define function girarRuleta() (¿cambió la lógica en el master?)')
    }
  }
}

// --- 3 + 4. Fragmentos y validación de selectores ---------------------------
const fragmentOut = [] // { name, html }
for (const comp of COMPONENTS) {
  const fragPath = path.join(MASTER_PATH, comp.file)
  if (!fs.existsSync(fragPath)) {
    fail(`[${comp.id}] no existe el fragmento ${comp.file}`)
    continue
  }
  const frag = fs.readFileSync(fragPath, 'utf8')
  const root = parse(frag)
  for (const field of comp.fields) {
    let matched
    try {
      matched = root.querySelectorAll(field.selector)
    } catch (e) {
      fail(`[${comp.id}] selector inválido "${field.selector}": ${e.message}`)
      continue
    }
    if (matched.length !== 1) {
      fail(`[${comp.id}] el selector "${field.selector}" (campo ${field.key}) resolvió a ${matched.length} nodos (se esperaba 1) en ${comp.file}`)
      continue
    }
    if (field.type === 'src' && matched[0].getAttribute('src') === undefined) {
      fail(`[${comp.id}] el nodo de "${field.key}" (${field.selector}) no tiene atributo src`)
    }
  }
  fragmentOut.push({ name: path.basename(comp.file), html: frag })
}

// --- 3b + 4b. Fragmento de la ruleta y validación de sus selectores ---------
const RULETA_FRAGMENT_FILE = 'templates/ruleta.html'
const ruletaFragPath = path.join(MASTER_PATH, RULETA_FRAGMENT_FILE)
let ruletaFragment = ''
if (!fs.existsSync(ruletaFragPath)) {
  fail(`[ruleta] no existe el fragmento ${RULETA_FRAGMENT_FILE}`)
} else {
  ruletaFragment = fs.readFileSync(ruletaFragPath, 'utf8')
  const root = parse(ruletaFragment)
  for (const { note, selector } of flattenSelectors()) {
    let matched
    try {
      matched = root.querySelectorAll(selector)
    } catch (e) {
      fail(`[ruleta] selector inválido "${selector}" (${note}): ${e.message}`)
      continue
    }
    if (matched.length !== 1) {
      fail(`[ruleta] el selector "${selector}" (${note}) resolvió a ${matched.length} nodos (se esperaba 1) en ${RULETA_FRAGMENT_FILE}`)
    }
  }
  for (const id of RULETA_CORE_IDS) {
    if (root.querySelectorAll(`#${id}`).length !== 1) {
      fail(`[ruleta] no se encontró id="${id}" en ${RULETA_FRAGMENT_FILE} (lo requiere girarRuleta())`)
    }
  }
}

// --- Abortar si hubo cualquier error (sin escribir nada) --------------------
if (errors.length) {
  console.error(`\n${RED}✗ Validación de contrato fallida — no se sincronizó nada.${RESET}`)
  console.error(`${RED}  La app sigue usando la última versión buena de los assets.${RESET}\n`)
  for (const e of errors) console.error(`  ${RED}•${RESET} ${e}`)
  console.error('')
  process.exit(1)
}

// --- 5. Escribir todo -------------------------------------------------------
fs.rmSync(ASSETS_DIR, { recursive: true, force: true })
fs.mkdirSync(FRAGMENTS_DIR, { recursive: true })
fs.writeFileSync(path.join(ASSETS_DIR, 'master.css'), masterCss, 'utf8')
fs.writeFileSync(path.join(ASSETS_DIR, 'scratch.template.js'), scratchTemplate, 'utf8')
fs.writeFileSync(path.join(ASSETS_DIR, 'ruleta.script.js'), ruletaScript, 'utf8')
for (const f of fragmentOut) fs.writeFileSync(path.join(FRAGMENTS_DIR, f.name), f.html, 'utf8')
fs.writeFileSync(path.join(FRAGMENTS_DIR, 'ruleta.html'), ruletaFragment, 'utf8')

const meta = {
  syncedAt: new Date().toISOString(),
  masterPath: MASTER_PATH,
  masterHash: crypto.createHash('sha256').update(html).digest('hex').slice(0, 16),
  themes,
  fragmentCount: fragmentOut.length + 1,
}
fs.writeFileSync(path.join(ASSETS_DIR, 'master.meta.json'), JSON.stringify(meta, null, 2), 'utf8')

console.log(`${GREEN}✓${RESET} ${fragmentOut.length} fragmentos + ruleta · ${themes.length} temas · CSS ${(masterCss.length / 1024).toFixed(0)}KB`)
console.log(`${GREEN}✓${RESET} temas: ${DIM}${themes.join(', ')}${RESET}`)
console.log(`${GREEN}✓ sync-master OK${RESET} ${DIM}(hash ${meta.masterHash})${RESET}`)

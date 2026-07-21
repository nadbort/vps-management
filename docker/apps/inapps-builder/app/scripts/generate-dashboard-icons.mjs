// ============================================================================
// generate-dashboard-icons.mjs — Genera los iconos de las cards del dashboard
// con OpenRouter (modelo openai/gpt-image-2, Unified Image API).
// ----------------------------------------------------------------------------
// Uso:
//   OPENROUTER_API_KEY=sk-... node scripts/generate-dashboard-icons.mjs [id...]
//   (sin argumentos: regenera TODOS los iconos de ICON_SPECS)
//
// Para agregar el icono de un tipo de inapp nuevo: agrega una entrada a
// ICON_SPECS con el mismo `id` que registraste en src/types/registry.tsx, y
// vuelve a correr este script (con OPENROUTER_API_KEY en el entorno). Nunca
// se commitea la key — solo los PNG resultantes en src/assets/dashboard-icons/.
// ============================================================================
import fs from 'node:fs'
import path from 'node:path'
import { fileURLToPath } from 'node:url'

const SCRIPT_DIR = path.dirname(fileURLToPath(import.meta.url))
const OUT_DIR = path.join(SCRIPT_DIR, '..', 'src', 'assets', 'dashboard-icons')

// Estilo compartido para que todos los iconos del dashboard luzcan consistentes.
// Nota: gpt-image-2 (vía OpenRouter) solo acepta background "auto"/"opaque" —
// no genera transparencia real — así que en vez de fondo transparente le
// pedimos el mismo color oscuro de las cards del dashboard (--panel-2), para
// que el icono se integre sin caja blanca alrededor.
const STYLE_SUFFIX =
  'Flat vector icon, single main subject centered, thick clean outlines, ' +
  'vibrant orange (#ff441f) and white accent colors on a SOLID dark background ' +
  'color #1e222b filling the entire square canvas edge-to-edge (no white, no ' +
  'checkered pattern, no vignette), minimalist app-dashboard-card icon style, ' +
  'no text, no shadows, no gradients.'

const ICON_SPECS = [
  { id: 'raspa-gana', prompt: `A scratch-off lottery card with a coin scratching it, revealing a star. ${STYLE_SUFFIX}` },
  { id: 'ruleta', prompt: `A carnival prize wheel (roulette wheel) with a pointer on top. ${STYLE_SUFFIX}` },
]

const API_KEY = process.env.OPENROUTER_API_KEY
if (!API_KEY) {
  console.error('Falta OPENROUTER_API_KEY en el entorno.')
  console.error('Uso: OPENROUTER_API_KEY=sk-... node scripts/generate-dashboard-icons.mjs [id...]')
  process.exit(1)
}

const requestedIds = process.argv.slice(2)
const specs = requestedIds.length ? ICON_SPECS.filter((s) => requestedIds.includes(s.id)) : ICON_SPECS
if (!specs.length) {
  console.error('Ningún id coincide con ICON_SPECS:', ICON_SPECS.map((s) => s.id).join(', '))
  process.exit(1)
}

fs.mkdirSync(OUT_DIR, { recursive: true })

for (const spec of specs) {
  process.stdout.write(`Generando icono "${spec.id}"… `)
  const res = await fetch('https://openrouter.ai/api/v1/images', {
    method: 'POST',
    headers: {
      Authorization: `Bearer ${API_KEY}`,
      'Content-Type': 'application/json',
    },
    body: JSON.stringify({
      model: 'openai/gpt-image-2',
      prompt: spec.prompt,
      n: 1,
      size: '1024x1024',
      quality: 'high',
      output_format: 'png',
      background: 'opaque',
    }),
  })

  if (!res.ok) {
    console.log('✗')
    console.error(`  HTTP ${res.status}: ${await res.text()}`)
    continue
  }

  const json = await res.json()
  const b64 = json?.data?.[0]?.b64_json
  if (!b64) {
    console.log('✗')
    console.error('  Respuesta sin b64_json:', JSON.stringify(json).slice(0, 400))
    continue
  }

  const outPath = path.join(OUT_DIR, `${spec.id}.png`)
  fs.writeFileSync(outPath, Buffer.from(b64, 'base64'))
  console.log(`✓ ${outPath}`)
}

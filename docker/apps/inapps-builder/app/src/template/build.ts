// ============================================================================
// Motor de render + buildDocument.
// - renderComponent: toma un fragmento REAL del master (sincronizado) y le
//   inyecta los valores del diseño según el manifiesto. Sin código por
//   componente: cambios de estructura en el master fluyen solos mientras los
//   selectores del manifiesto sigan resolviendo.
// - buildDocument: ensambla el documento completo (mismo esqueleto que
//   inappMaster.html) en modo 'export' (limpio, para Braze) o 'preview'
//   (con data-slot/-field, contenteditable, stub de brazeBridge e imágenes
//   proxiadas para que el canvas no quede "tainted").
// ============================================================================
import { COMPONENTS, type ComponentDef, type FieldDef } from './manifests'
import { activeFields, findComponent, type RaspaDesign } from '../model'
import masterCss from './assets/master.css?raw'
import scratchTemplate from './assets/scratch.template.js?raw'
import metaJson from './assets/master.meta.json'

export const MASTER_META = metaJson as { themes: string[]; masterHash: string; syncedAt: string }

const fragmentModules = import.meta.glob('./assets/fragments/*.html', {
  query: '?raw',
  import: 'default',
  eager: true,
}) as Record<string, string>

const fragmentByBasename: Record<string, string> = {}
for (const [p, content] of Object.entries(fragmentModules)) {
  fragmentByBasename[p.split('/').pop()!] = content
}

function fragmentFor(comp: ComponentDef): string {
  const base = comp.file.split('/').pop()!
  return fragmentByBasename[base] ?? `<!-- fragmento ausente: ${comp.file} -->`
}

export type BuildMode = 'export' | 'preview'
const BRAZE_HOST = 'https://braze-images.com'

const escHtml = (s: string) =>
  s.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;')
const escAttr = (s: string) =>
  s.replace(/&/g, '&amp;').replace(/"/g, '&quot;').replace(/</g, '&lt;').replace(/>/g, '&gt;')

/** En preview, las imágenes de Braze pasan por el proxy con CORS. */
function proxied(url: string, mode: BuildMode): string {
  if (mode === 'preview' && url.startsWith(BRAZE_HOST)) return '/img-proxy' + url.slice(BRAZE_HOST.length)
  return url
}

// --- Render de un componente (header o deal) --------------------------------

export function renderComponent(
  comp: ComponentDef,
  fields: Record<string, string>,
  slot: 'header' | 'deal',
  mode: BuildMode,
): string {
  const doc = new DOMParser().parseFromString(fragmentFor(comp), 'text/html')
  const root = doc.body.firstElementChild as HTMLElement | null
  if (!root) return ''

  for (const field of comp.fields) {
    applyField(root, field, fields, slot, mode)
  }

  if (mode === 'preview') root.setAttribute('data-slot', slot)
  return root.outerHTML
}

function applyField(
  root: HTMLElement,
  field: FieldDef,
  fields: Record<string, string>,
  slot: string,
  mode: BuildMode,
) {
  if (field.type === 'titleSplit') {
    const node = root.querySelector(field.selector) as HTMLElement | null
    if (!node) return
    const cls = node.getAttribute('class') ?? ''
    const before = fields[field.before.key] ?? ''
    const after = fields[field.after.key] ?? ''
    const df = (k: string) => (mode === 'preview' ? ` data-slot="${slot}" data-field="${slot}.${k}" contenteditable="plaintext-only"` : '')
    node.outerHTML =
      `<span class="${cls} texto-antes-de-raspar"${df(field.before.key)}>${escHtml(before)}</span>` +
      `<span class="${cls} texto-despues-de-raspar" style="display: none;"${df(field.after.key)}>${escHtml(after)}</span>`
    return
  }

  const node = root.querySelector(field.selector) as HTMLElement | null
  if (!node) return
  const value = fields[field.key] ?? ''

  switch (field.type) {
    case 'src':
      node.setAttribute('src', proxied(value, mode))
      break
    case 'href':
      node.setAttribute('href', value)
      break
    case 'html':
      node.innerHTML = value
      break
    case 'text':
    case 'textarea':
      node.textContent = value
      if (mode === 'preview') node.setAttribute('contenteditable', 'plaintext-only')
      break
  }
  if (mode === 'preview' && field.type !== 'html') {
    node.setAttribute('data-slot', slot)
    node.setAttribute('data-field', `${slot}.${field.key}`)
  }
}

// --- Script del raspable con tokens sustituidos -----------------------------

function renderScratchScript(d: RaspaDesign, mode: BuildMode): string {
  return scratchTemplate
    .replaceAll('__SCRATCH_COVER__', proxied(d.scratch.coverImage, mode))
    .replaceAll('__REVEAL_THRESHOLD__', String(d.scratch.revealThreshold))
    .replaceAll('__AUTO_REVEAL_MS__', String(Math.round(d.scratch.autoRevealSeconds * 1000)))
    .replaceAll('__BRAZE_EVENT__', d.scratch.brazeEvent)
    .replaceAll('__BRAZE_CAMPAIGN__', d.scratch.brazeCampaign)
}

// --- Stub de brazeBridge + CSS de selección (solo preview) ------------------

const BRAZE_STUB = `<script>
  window.brazeBridge = {
    logClick: function(id){ post('logClick', id); },
    logCustomEvent: function(name, props){ post('logCustomEvent', name, props); },
    changeUser: function(){}, requestImmediateDataFlush: function(){},
    closeMessage: function(){ post('closeMessage'); }
  };
  function post(){ try { parent.postMessage({ __inapp: 'braze', args: Array.from(arguments) }, '*'); } catch(e){} }
</script>`

const PREVIEW_CSS = `
  [data-slot]{ transition: outline .1s; }
  [data-slot]:hover{ outline: 1px dashed rgba(255,68,31,.7); outline-offset: 2px; cursor: pointer; }
  [contenteditable]:hover{ cursor: text; }
  .inapp-slot-selected{ outline: 2px solid #ff441f !important; outline-offset: 2px; }
  [contenteditable]:focus{ outline: 2px solid #2f7bff !important; outline-offset: 2px; }
`

// --- Ensamblaje del documento -----------------------------------------------

function overlayClass(d: RaspaDesign): string {
  if (d.overlay.position === 'none') return 'overlay-base overlay-none'
  return `overlay-base overlay-${d.overlay.position} intensidad-${d.overlay.intensity}`
}

function ctaBlock(d: RaspaDesign, mode: BuildMode): string {
  const slotAttr = mode === 'preview' ? ' data-slot="cta"' : ''
  const textAttr = mode === 'preview' ? ' data-slot="cta" data-field="cta.text" contenteditable="plaintext-only"' : ''
  const href = mode === 'preview' ? '#' : escAttr(d.cta.href)
  return `<div class="atomo-caja-cta"${slotAttr}>
        <a class="cta-base cta-${escAttr(d.cta.style)}" href="${href}" onclick="brazeBridge.logClick('0');brazeBridge.closeMessage();return false;">
          <span class="txt-gradiente"${textAttr}>${escHtml(d.cta.text)}</span>
        </a>
      </div>`
}

function legalBlock(d: RaspaDesign, mode: BuildMode): string {
  if (!d.legal.visible) return ''
  const attr = mode === 'preview' ? ' data-slot="legal" data-field="legal.text" contenteditable="plaintext-only"' : ''
  return `<span class="text-legal align-center"${attr}>${escHtml(d.legal.text)}</span>`
}

export function buildDocument(d: RaspaDesign, mode: BuildMode): string {
  const headerComp = findComponent(d.header.componentId) ?? COMPONENTS.find((c) => c.kind === 'header')!
  const dealComp = findComponent(d.deal.componentId) ?? COMPONENTS.find((c) => c.kind === 'deal')!
  const headerHtml = renderComponent(headerComp, activeFields(d.header), 'header', mode)
  const dealHtml = renderComponent(dealComp, activeFields(d.deal), 'deal', mode)

  const bg = d.bgImage.trim() ? `url('${escAttr(proxied(d.bgImage, mode))}')` : 'none'
  const bgSlot = mode === 'preview' ? ' data-slot="bg"' : ''
  const cintillo = d.cintillo ? '<div class="cintillo"></div>' : ''
  const close = d.closeButton ? '<a href="#" class="close" onclick="brazeBridge.closeMessage();return false;"></a>' : ''

  // En preview reescribimos las URLs de Braze del CSS (fuentes, fondos) al
  // proxy para que carguen same-origin y el PNG no salga con fuente fallback.
  const cssOut = mode === 'preview' ? masterCss.replaceAll(BRAZE_HOST, '/img-proxy') : masterCss
  const head = `<style>${cssOut}${mode === 'preview' ? PREVIEW_CSS : ''}</style>`
  const stub = mode === 'preview' ? BRAZE_STUB : ''

  return `<!doctype html>
<html lang="es">
<head>
<meta charset="UTF-8">
<meta name="viewport" content="width=device-width, initial-scale=1.0">
${head}
${stub}
</head>
<body data-theme="${escAttr(d.theme)}">
  <div class="contenedorfondo-flex ${escAttr(d.layout)}">
    <div class="backdrop-cierre" onclick="brazeBridge.closeMessage()"></div>
    <div class="contenedorinapp-flex"${bgSlot} style="--bg-image: ${bg};">
      <div class="${overlayClass(d)}"></div>
      ${cintillo}
      <div class="contenedor-padding-centrado gap-lg">
        ${headerHtml}
        <div class="scratch-card-container">
          <div class="prize-layer gap-xs">
            ${dealHtml}
            ${ctaBlock(d, mode)}
          </div>
          <canvas id="scratch-canvas"></canvas>
        </div>
        ${legalBlock(d, mode)}
      </div>
    </div>
    ${close}
  </div>
  <script>${renderScratchScript(d, mode)}</script>
</body>
</html>`
}

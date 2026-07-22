// ============================================================================
// Ensamblaje del documento completo. El esqueleto (doctype, CSS, wrapper,
// overlay, cintillo, botón de cerrar) es el mismo para TODOS los tipos de
// inapp — solo cambia el contenido interno de `contenedor-padding-centrado`
// y el script del final del body, que provee cada tipo via REGISTRY
// (ver types/registry.tsx).
// ============================================================================
import type { Design } from '../model'
import { REGISTRY } from '../types/registry'
import masterCss from './assets/master.css?raw'
import metaJson from './assets/master.meta.json'
import { proxied, escAttr, type BuildMode } from './domUtils'

export type { BuildMode }
export const MASTER_META = metaJson as { themes: string[]; masterHash: string; syncedAt: string }

const BRAZE_HOST = 'https://braze-images.com'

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

// --- Ensamblaje --------------------------------------------------------------

function overlayClass(d: Design): string {
  if (d.overlay.position === 'none') return 'overlay-base overlay-none'
  return `overlay-base overlay-${d.overlay.position} intensidad-${d.overlay.intensity}`
}

export function buildDocument(d: Design, mode: BuildMode): string {
  const def = REGISTRY[d.type]
  const innerHtml = def.buildInner(d, mode)
  const scriptHtml = def.bodyScript(d, mode)

  const bg = d.bgImage.trim() ? `url('${escAttr(proxied(d.bgImage, mode))}')` : 'none'
  const bgSlot = mode === 'preview' ? ' data-slot="bg"' : ''
  const cintillo = d.cintillo ? '<div class="cintillo"></div>' : ''
  const close = d.closeButton ? '<a href="#" class="close" onclick="brazeBridge.closeMessage();return false;"></a>' : ''

  // El contenido normalmente se envuelve en un contenedor de contenido único
  // (`contenedor-padding-centrado`), pero un tipo con `rawContent` (el inapp
  // estático) emite sus propios contenedores, así que su innerHtml va directo.
  const contClass = def.containerClass?.(d) ?? 'contenedor-padding-centrado gap-lg'
  const contentArea = def.rawContent
    ? innerHtml
    : `<div class="${contClass}">
        ${innerHtml}
      </div>`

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
      ${contentArea}
    </div>
    ${close}
  </div>
  <script>${scriptHtml}</script>
</body>
</html>`
}

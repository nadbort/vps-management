// ============================================================================
// Motor de render de "Raspa y Gana": toma los fragmentos REALES del master
// (sincronizados por sync-master.mjs) y les inyecta los valores del diseño
// según manifests.js. Sin código por componente: cambios de estructura en el
// master fluyen solos mientras los selectores del manifiesto sigan resolviendo.
// ============================================================================
import { COMPONENTS, type ComponentDef, type FieldDef } from '../../template/manifests'
import { activeFields, findComponent, type RaspaDesign } from './model'
import scratchTemplate from '../../template/assets/scratch.template.js?raw'
import { proxied, escHtml, escAttr, type BuildMode } from '../../template/domUtils'

const fragmentModules = import.meta.glob('../../template/assets/fragments/*.html', {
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

export function buildInner(d: RaspaDesign, mode: BuildMode): string {
  const headerComp = findComponent(d.header.componentId) ?? COMPONENTS.find((c) => c.kind === 'header')!
  const dealComp = findComponent(d.deal.componentId) ?? COMPONENTS.find((c) => c.kind === 'deal')!
  const headerHtml = renderComponent(headerComp, activeFields(d.header), 'header', mode)
  const dealHtml = renderComponent(dealComp, activeFields(d.deal), 'deal', mode)

  return `${headerHtml}
        <div class="scratch-card-container">
          <div class="prize-layer gap-xs">
            ${dealHtml}
            ${ctaBlock(d, mode)}
          </div>
          <canvas id="scratch-canvas"></canvas>
        </div>
        ${legalBlock(d, mode)}`
}

export function bodyScript(d: RaspaDesign, mode: BuildMode): string {
  return scratchTemplate
    .replaceAll('__SCRATCH_COVER__', proxied(d.scratch.coverImage, mode))
    .replaceAll('__REVEAL_THRESHOLD__', String(d.scratch.revealThreshold))
    .replaceAll('__AUTO_REVEAL_MS__', String(Math.round(d.scratch.autoRevealSeconds * 1000)))
    .replaceAll('__BRAZE_EVENT__', d.scratch.brazeEvent)
    .replaceAll('__BRAZE_CAMPAIGN__', d.scratch.brazeCampaign)
}

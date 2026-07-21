// ============================================================================
// Motor de render de "Ruleta". A diferencia de Raspa y Gana no hay variantes
// de componente para elegir — es una plantilla fija (fragmento único
// `templates/ruleta.html` sincronizado tal cual), así que los campos se
// inyectan a mano usando los selectores de manifest.js en vez del motor
// genérico de manifests.js (pensado para variantes intercambiables).
// ============================================================================
import ruletaFragment from '../../template/assets/fragments/ruleta.html?raw'
import ruletaScriptRaw from '../../template/assets/ruleta.script.js?raw'
import { RULETA_SELECTORS } from './manifest'
import type { RuletaDesign } from './model'
import { proxied, escAttr, type BuildMode } from '../../template/domUtils'

const PRIZE_KEYS = ['top', 'left', 'right', 'bottom'] as const

// Un <img src=""> hace que el navegador re-solicite el documento actual como
// si fuera una imagen (bug clásico de HTML) — mejor un pixel transparente
// inerte cuando el campo está vacío (p.ej. el logo central opcional).
const TRANSPARENT_PX =
  'data:image/png;base64,iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mNk+M9QDwADhgGAWjR9awAAAABJRU5ErkJggg=='

function q(root: ParentNode, selector: string): HTMLElement | null {
  return root.querySelector(selector) as HTMLElement | null
}

function setText(el: HTMLElement | null, value: string, dataSlot: string, field: string, mode: BuildMode) {
  if (!el) return
  el.textContent = value
  if (mode === 'preview') {
    el.setAttribute('data-slot', dataSlot)
    el.setAttribute('data-field', field)
    el.setAttribute('contenteditable', 'plaintext-only')
  }
}

function setSrc(el: HTMLElement | null, value: string, dataSlot: string, field: string, mode: BuildMode) {
  if (!el) return
  el.setAttribute('src', value ? proxied(value, mode) : TRANSPARENT_PX)
  if (mode === 'preview') {
    el.setAttribute('data-slot', dataSlot)
    el.setAttribute('data-field', field)
  }
}

function setIconBg(el: HTMLElement | null, value: string, dataSlot: string, field: string, mode: BuildMode) {
  if (!el) return
  el.style.setProperty('--icono-url', `url('${proxied(value, mode)}')`)
  if (mode === 'preview') {
    el.setAttribute('data-slot', dataSlot)
    el.setAttribute('data-field', field)
  }
}

function setCta(
  linkEl: HTMLElement | null,
  textEl: HTMLElement | null,
  cta: { text: string; style: string; href?: string },
  dataSlot: string,
  fieldPrefix: string,
  mode: BuildMode,
) {
  if (linkEl) {
    linkEl.setAttribute('class', `cta-base cta-${escAttr(cta.style)}`)
    if (cta.href !== undefined) linkEl.setAttribute('href', mode === 'preview' ? '#' : escAttr(cta.href))
  }
  setText(textEl, cta.text, dataSlot, `${fieldPrefix}.text`, mode)
}

export function buildInner(d: RuletaDesign, mode: BuildMode): string {
  const doc = new DOMParser().parseFromString(ruletaFragment, 'text/html')
  const root = doc.body.firstElementChild as HTMLElement
  const sel = RULETA_SELECTORS

  // Estampar data-slot en los CONTENEDORES (no solo en los campos de texto)
  // para que un clic en cualquier punto de la zona (p.ej. el fondo del botón,
  // no solo el texto) seleccione la pestaña correcta — si no, el clic
  // "sube" hasta el data-slot="bg" del wrapper general.
  if (mode === 'preview') {
    q(root, '#gira-ruleta-header')?.setAttribute('data-slot', 'header')
    q(root, '#container-rosca')?.setAttribute('data-slot', 'wheel')
    q(root, '#girar-ruleta-footer')?.setAttribute('data-slot', 'wheel')
    q(root, '#pantalla-resultado-ruleta')?.setAttribute('data-slot', 'result')
  }

  setSrc(q(root, sel.headerTagImg), d.header.tagImg, 'header', 'header.tagImg', mode)
  setText(q(root, sel.headerTitle), d.header.title, 'header', 'header.title', mode)

  const logoWrap = q(root, sel.centerLogoWrap)
  if (logoWrap) {
    logoWrap.style.display = d.wheel.centerLogo.enabled ? 'flex' : 'none'
    if (mode === 'preview') logoWrap.setAttribute('data-slot', 'wheel')
  }
  setSrc(q(root, sel.centerLogoImg), d.wheel.centerLogo.url, 'wheel', 'wheel.centerLogo.url', mode)

  PRIZE_KEYS.forEach((key, i) => {
    const prizeSel = sel.prizes[key]
    const prize = d.wheel.prizes[i]
    setIconBg(q(root, prizeSel.icon), prize.iconUrl, 'wheel', `wheel.prizes.${i}.iconUrl`, mode)
    setText(q(root, prizeSel.text), prize.text, 'wheel', `wheel.prizes.${i}.text`, mode)
  })

  setCta(q(root, sel.spinCtaLink), q(root, sel.spinCtaText), d.spin.cta, 'wheel', 'spin.cta', mode)
  const spinLegalEl = q(root, sel.spinLegal)
  if (spinLegalEl) {
    if (!d.spin.legal.visible) spinLegalEl.remove()
    else setText(spinLegalEl, d.spin.legal.text, 'wheel', 'spin.legal.text', mode)
  }

  setSrc(q(root, sel.resultTagImg), d.result.tagImg, 'result', 'result.tagImg', mode)
  setText(q(root, sel.resultTitle), d.result.title, 'result', 'result.title', mode)
  setSrc(q(root, sel.resultLogoAliado), d.result.logoAliado, 'result', 'result.logoAliado', mode)
  setSrc(q(root, sel.resultImgPremio), d.result.imgPremio, 'result', 'result.imgPremio', mode)
  setCta(q(root, sel.resultCtaLink), q(root, sel.resultCtaText), d.result.cta, 'result', 'result.cta', mode)
  const resultLegalEl = q(root, sel.resultLegal)
  if (resultLegalEl) {
    if (!d.result.legal.visible) resultLegalEl.remove()
    else setText(resultLegalEl, d.result.legal.text, 'result', 'result.legal.text', mode)
  }

  return root.innerHTML
}

export function bodyScript(): string {
  return ruletaScriptRaw
}

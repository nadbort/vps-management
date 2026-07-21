// ============================================================================
// FUENTE ÚNICA DE VERDAD de los selectores del fragmento `templates/ruleta.html`
// del master. La ruleta no tiene variantes intercambiables (a diferencia de
// los headers/deals de Raspa y Gana) — es una plantilla fija, así que en vez
// del motor genérico de manifests.js, render.ts inyecta los campos a mano
// usando estos selectores. sync-master.mjs valida que cada uno siga
// resolviendo antes de cada deploy (misma filosofía "Opción A").
// ============================================================================

/** @type {import('./manifest').RuletaSelectors} */
export const RULETA_SELECTORS = {
  headerTagImg: '#gira-ruleta-header img.pildora-tag-img',
  headerTitle: '#gira-ruleta-header .text-h2',
  centerLogoWrap: '.ruleta-centro-logo',
  centerLogoImg: '.ruleta-centro-logo img',
  prizes: {
    top: { icon: '.premio-top .atomo-icono', text: '.premio-top .text-body2' },
    left: { icon: '.premio-left .atomo-icono', text: '.premio-left .text-body2' },
    right: { icon: '.premio-right .atomo-icono', text: '.premio-right .text-body2' },
    bottom: { icon: '.premio-bottom .atomo-icono', text: '.premio-bottom .text-body2' },
  },
  spinCtaLink: '#girar-ruleta-footer .atomo-caja-cta a',
  spinCtaText: '#girar-ruleta-footer .txt-gradiente',
  spinLegal: '#girar-ruleta-footer .text-legal',
  resultTagImg: '#pantalla-resultado-ruleta img.pildora-tag-img',
  resultTitle: '#pantalla-resultado-ruleta .text-h2',
  resultLogoAliado: '#pantalla-resultado-ruleta .atomo-logo-flotante img',
  resultImgPremio: '#pantalla-resultado-ruleta .org-caja-deal > img',
  resultCtaLink: '#pantalla-resultado-ruleta .atomo-caja-cta a',
  resultCtaText: '#pantalla-resultado-ruleta .txt-gradiente',
  resultLegal: '#pantalla-resultado-ruleta .text-legal',
}

/** Clases/ids núcleo de los que depende girarRuleta() y el layout de la rueda. */
export const RULETA_CORE_CLASSES = [
  'ruleta-container', 'ruleta-pointer', 'ruleta-wheel', 'premio-ruleta',
  'premio-top', 'premio-left', 'premio-right', 'premio-bottom',
  'ruleta-centro-logo', 'pantalla-resultado-ruleta', 'contenido-resultado-ruleta',
]
export const RULETA_CORE_IDS = [
  'gira-ruleta-header', 'container-rosca', 'rosca', 'girar-ruleta-footer', 'pantalla-resultado-ruleta',
]

/** Devuelve la lista plana {selector, note} para validar contra el fragmento. */
export function flattenSelectors() {
  const s = RULETA_SELECTORS
  const out = [
    ['headerTagImg', s.headerTagImg], ['headerTitle', s.headerTitle],
    ['centerLogoWrap', s.centerLogoWrap], ['centerLogoImg', s.centerLogoImg],
    ['spinCtaLink', s.spinCtaLink], ['spinCtaText', s.spinCtaText], ['spinLegal', s.spinLegal],
    ['resultTagImg', s.resultTagImg], ['resultTitle', s.resultTitle],
    ['resultLogoAliado', s.resultLogoAliado], ['resultImgPremio', s.resultImgPremio],
    ['resultCtaLink', s.resultCtaLink], ['resultCtaText', s.resultCtaText], ['resultLegal', s.resultLegal],
  ]
  for (const [pos, sel] of Object.entries(s.prizes)) {
    out.push([`prize.${pos}.icon`, sel.icon], [`prize.${pos}.text`, sel.text])
  }
  return out.map(([note, selector]) => ({ note, selector }))
}

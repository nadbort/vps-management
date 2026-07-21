// ============================================================================
// Detección/aplicación del estado "revelado" para el export PNG de
// Raspa y Gana (premio revelado tras rascar).
// ============================================================================

/** ¿El preview en vivo ya fue raspado (premio revelado)? */
export function isRevealed(iframe: HTMLIFrameElement | null): boolean {
  try {
    const doc = iframe?.contentDocument
    const win = iframe?.contentWindow
    if (!doc || !win) return false
    const canvas = doc.getElementById('scratch-canvas') as HTMLCanvasElement | null
    if (canvas && (canvas.style.display === 'none' || win.getComputedStyle(canvas).display === 'none')) return true
    const after = doc.querySelector('.texto-despues-de-raspar') as HTMLElement | null
    if (after && win.getComputedStyle(after).display !== 'none') return true
    return false
  } catch {
    return false
  }
}

/** Replica en el documento capturado el estado "premio revelado" (oculta el
 *  canvas y muestra el texto de después de raspar), igual que showCta(). */
export function applyRevealed(doc: Document) {
  const canvas = doc.getElementById('scratch-canvas')
  if (canvas) (canvas as HTMLElement).style.display = 'none'
  doc.querySelectorAll<HTMLElement>('.texto-antes-de-raspar').forEach((e) => (e.style.display = 'none'))
  doc.querySelectorAll<HTMLElement>('.texto-despues-de-raspar').forEach((e) => (e.style.display = 'inline-block'))
}

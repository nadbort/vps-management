// ============================================================================
// Detección/aplicación del estado "revelado" para el export PNG de Ruleta
// (pantalla de resultado tras girar). Replica lo que hace ejecutarSalidaFinal()
// en el script real, sin correr la animación de 9s.
// ============================================================================

/** ¿El preview en vivo ya terminó de girar (pantalla de resultado visible)? */
export function isRevealed(iframe: HTMLIFrameElement | null): boolean {
  try {
    const doc = iframe?.contentDocument
    const win = iframe?.contentWindow
    if (!doc || !win) return false
    const resultado = doc.getElementById('pantalla-resultado-ruleta')
    if (!resultado) return false
    return win.getComputedStyle(resultado).display !== 'none'
  } catch {
    return false
  }
}

export function applyRevealed(doc: Document) {
  const header = doc.getElementById('gira-ruleta-header')
  const container = doc.getElementById('container-rosca')
  const footer = doc.getElementById('girar-ruleta-footer')
  const resultado = doc.getElementById('pantalla-resultado-ruleta')
  if (header) header.style.display = 'none'
  if (container) container.style.setProperty('display', 'none', 'important')
  if (footer) footer.style.display = 'none'
  if (resultado) {
    resultado.style.display = 'flex'
    resultado.style.opacity = '1'
  }
}

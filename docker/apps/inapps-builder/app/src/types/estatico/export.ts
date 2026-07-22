// ============================================================================
// Export helpers del "Inapp estático". No es un template interactivo (no hay
// estado "revelado" que reproducir), así que el PNG captura el diseño tal cual.
// ============================================================================

export function isRevealed(_iframe: HTMLIFrameElement | null): boolean {
  return false
}

export function applyRevealed(_doc: Document): void {
  /* no-op: el inapp estático no tiene animación ni estado revelado */
}

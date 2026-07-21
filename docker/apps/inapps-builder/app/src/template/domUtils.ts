// ============================================================================
// Utilidades de render compartidas por TODOS los tipos de inapp.
// ============================================================================
export type BuildMode = 'export' | 'preview'

export const BRAZE_HOST = 'https://braze-images.com'

export const escHtml = (s: string) =>
  s.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;')
export const escAttr = (s: string) =>
  s.replace(/&/g, '&amp;').replace(/"/g, '&quot;').replace(/</g, '&lt;').replace(/>/g, '&gt;')

/** En preview, las imágenes de Braze pasan por el proxy con CORS. */
export function proxied(url: string, mode: BuildMode): string {
  if (mode === 'preview' && url.startsWith(BRAZE_HOST)) return '/img-proxy' + url.slice(BRAZE_HOST.length)
  return url
}

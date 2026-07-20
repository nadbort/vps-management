// ============================================================================
// Exportaciones. Nada sale del navegador: todo se genera en cliente.
// ============================================================================
import { toPng } from 'html-to-image'
import { buildDocument } from '../template/build'
import masterCss from '../template/assets/master.css?raw'
import type { RaspaDesign } from '../model'

const BRAZE_HOST = 'https://braze-images.com'

async function blobToDataUri(blob: Blob): Promise<string> {
  return new Promise((resolve, reject) => {
    const reader = new FileReader()
    reader.onload = () => resolve(String(reader.result))
    reader.onerror = reject
    reader.readAsDataURL(blob)
  })
}

/**
 * html-to-image detecta internamente qué @font-face están "en uso" y solo
 * embebe esas — pero falla en detectar variantes con nombre de familia propio
 * (p.ej. "PP Object Sans Bold"), aunque el navegador ya las tenga cargadas.
 * Por eso construimos el fontEmbedCSS nosotros mismos: parseamos los
 * @font-face reales del master, descargamos cada archivo por el proxy
 * (same-origin, con CORS) y los embebemos como data URI. Se cachea porque
 * las fuentes no cambian entre exports.
 */
let fontEmbedCssCache: string | null = null
async function buildFontEmbedCss(): Promise<string> {
  if (fontEmbedCssCache) return fontEmbedCssCache
  const rules = [...masterCss.matchAll(/@font-face\s*{[^}]*}/g)].map((m) => m[0])
  const out: string[] = []
  for (const rule of rules) {
    const urlMatch = rule.match(/url\((['"]?)(https:\/\/braze-images\.com[^'")]+)\1\)/)
    if (!urlMatch) continue
    const proxied = urlMatch[2].replace(BRAZE_HOST, '/img-proxy')
    try {
      const res = await fetch(proxied)
      if (!res.ok) continue
      const dataUri = await blobToDataUri(await res.blob())
      out.push(rule.replace(urlMatch[0], `url(${dataUri})`))
    } catch {
      // Si una fuente puntual falla, seguimos con las demás en vez de abortar.
    }
  }
  fontEmbedCssCache = out.join('\n')
  return fontEmbedCssCache
}

export function slug(name: string): string {
  return (
    name
      .toLowerCase()
      .normalize('NFD')
      .replace(/[̀-ͯ]/g, '')
      .replace(/[^a-z0-9]+/g, '-')
      .replace(/^-+|-+$/g, '') || 'inapp'
  )
}

function triggerDownload(blob: Blob, filename: string) {
  const url = URL.createObjectURL(blob)
  const a = document.createElement('a')
  a.href = url
  a.download = filename
  document.body.appendChild(a)
  a.click()
  a.remove()
  setTimeout(() => URL.revokeObjectURL(url), 1000)
}

/** Devuelve el peso en KB del HTML generado (para el toast). */
export async function copyHtmlToClipboard(d: RaspaDesign): Promise<number> {
  const html = buildDocument(d, 'export')
  await navigator.clipboard.writeText(html)
  return Math.round((new Blob([html]).size / 1024) * 10) / 10
}

export function downloadHtml(d: RaspaDesign) {
  const html = buildDocument(d, 'export')
  triggerDownload(new Blob([html], { type: 'text/html;charset=utf-8' }), `${slug(d.meta.name)}.html`)
}

export function exportJson(d: RaspaDesign) {
  triggerDownload(
    new Blob([JSON.stringify(d, null, 2)], { type: 'application/json' }),
    `${slug(d.meta.name)}.json`,
  )
}

export function readJsonFile(file: File): Promise<unknown> {
  return new Promise((resolve, reject) => {
    const reader = new FileReader()
    reader.onload = () => {
      try {
        resolve(JSON.parse(String(reader.result)))
      } catch (e) {
        reject(new Error('El archivo no es un JSON válido'))
      }
    }
    reader.onerror = () => reject(new Error('No se pudo leer el archivo'))
    reader.readAsText(file)
  })
}

// PNG transparente 1x1: reemplaza cualquier imagen que no se pueda embeber
// (host sin CORS) para que la captura NO falle. Las imágenes de Braze sí se
// embeben porque van proxiadas (same-origin).
const TRANSPARENT_PX =
  'data:image/png;base64,iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mNk+M9QDwADhgGAWjR9awAAAABJRU5ErkJggg=='

const CAPTURE_WIDTH = 390

function waitImages(doc: Document): Promise<unknown> {
  return Promise.all(
    [...doc.images].map((img) =>
      img.complete ? Promise.resolve() : new Promise((r) => { img.onload = img.onerror = () => r(null) }),
    ),
  )
}

/** ¿El preview en vivo ya fue raspado (premio revelado)? */
function isLiveRevealed(iframe: HTMLIFrameElement | null): boolean {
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
function applyRevealed(doc: Document) {
  const canvas = doc.getElementById('scratch-canvas')
  if (canvas) canvas.style.display = 'none'
  doc.querySelectorAll<HTMLElement>('.texto-antes-de-raspar').forEach((e) => (e.style.display = 'none'))
  doc.querySelectorAll<HTMLElement>('.texto-despues-de-raspar').forEach((e) => (e.style.display = 'inline-block'))
}

/**
 * PNG del preview. Renderizamos en un iframe temporal con las MISMAS
 * dimensiones del preview visible (ancho fijo + alto del "teléfono"), para
 * conservar la proporción que ve el usuario: la tarjeta queda centrada con el
 * fondo oscuro arriba/abajo (via `justify-content:center` del inapp-center) en
 * vez de recortarse a la altura del contenido (que deformaba el estado
 * revelado). Solo crece si el contenido supera el alto del teléfono, para no
 * recortar. Forzamos `align-items:center` porque html-to-image renderiza mal
 * el centrado por `margin:auto` de un flex item (descentraba el scratch).
 * Las imágenes de Braze van proxiadas (same-origin); las de otros hosts sin
 * CORS se sustituyen por un pixel transparente en vez de romper la captura.
 * Si el preview en vivo ya fue raspado, el PNG muestra el premio revelado.
 */
export async function exportPng(iframe: HTMLIFrameElement, d: RaspaDesign) {
  const revealed = isLiveRevealed(iframe)

  // Dimensiones del preview en vivo → conservan la proporción del teléfono.
  let capW = CAPTURE_WIDTH
  let minH = Math.round((CAPTURE_WIDTH * 844) / 390)
  try {
    if (iframe?.clientWidth && iframe?.clientHeight) {
      capW = iframe.clientWidth
      minH = iframe.clientHeight
    }
  } catch { /* usa fallback */ }

  const cap = document.createElement('iframe')
  cap.setAttribute('sandbox', 'allow-scripts allow-same-origin')
  cap.style.cssText = `position:fixed;left:-10000px;top:0;width:${capW}px;height:${minH}px;border:0;background:#000;`
  document.body.appendChild(cap)

  try {
    await new Promise((res) => {
      cap.onload = () => res(null)
      cap.srcdoc = buildDocument(d, 'preview')
    })
    const cdoc = cap.contentDocument!

    const clean = cdoc.createElement('style')
    clean.textContent =
      '[data-slot],.inapp-slot-selected,[contenteditable]{outline:none !important;}' +
      '.contenedor-padding-centrado{align-items:center !important;}' +
      '.scratch-card-container{margin-left:0 !important;margin-right:0 !important;}'
    cdoc.head.appendChild(clean)

    // Esperar fuentes + imágenes y que el script del raspable dibuje el canvas.
    try { await (cdoc as any).fonts?.ready } catch { /* noop */ }
    await waitImages(cdoc)
    await new Promise((r) => setTimeout(r, 450))
    // Si el usuario ya raspó en el preview, reproducimos el estado revelado.
    if (revealed) applyRevealed(cdoc)

    // Altura = alto del teléfono como mínimo (tarjeta centrada con fondo), y
    // solo mayor si el contenido no cabe (para no recortarlo).
    let height = Math.max(minH, cdoc.documentElement.scrollHeight, cdoc.body.scrollHeight)
    cap.style.height = height + 'px'
    void cap.offsetHeight
    await new Promise((r) => setTimeout(r, 150))
    height = Math.max(minH, cdoc.documentElement.scrollHeight, cdoc.body.scrollHeight)

    const fontEmbedCSS = await buildFontEmbedCss()
    const opts = {
      pixelRatio: 2,
      width: capW,
      height,
      backgroundColor: '#000000',
      cacheBust: false,
      imagePlaceholder: TRANSPARENT_PX,
      fontEmbedCSS,
    }

    let dataUrl: string
    try {
      dataUrl = await toPng(cdoc.body, opts)
    } catch (e) {
      console.error('exportPng: reintentando sin fuentes tras', e)
      dataUrl = await toPng(cdoc.body, { ...opts, skipFonts: true })
    }
    const blob = await (await fetch(dataUrl)).blob()
    triggerDownload(blob, `${slug(d.meta.name)}.png`)
  } finally {
    cap.remove()
  }
}

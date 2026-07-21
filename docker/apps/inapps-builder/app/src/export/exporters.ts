// ============================================================================
// Exportaciones. Nada sale del navegador: todo se genera en cliente.
// ============================================================================
import { toPng } from 'html-to-image'
import { buildDocument } from '../template/build'
import masterCss from '../template/assets/master.css?raw'
import type { Design } from '../model'
import { REGISTRY } from '../types/registry'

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
export async function copyHtmlToClipboard(d: Design): Promise<number> {
  const html = buildDocument(d, 'export')
  await navigator.clipboard.writeText(html)
  return Math.round((new Blob([html]).size / 1024) * 10) / 10
}

export function downloadHtml(d: Design) {
  const html = buildDocument(d, 'export')
  triggerDownload(new Blob([html], { type: 'text/html;charset=utf-8' }), `${slug(d.meta.name)}.html`)
}

export function exportJson(d: Design) {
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

/**
 * html-to-image serializa el DOM a una representación estática y NO resuelve
 * `var(...)` en atributos de presentación SVG (`fill="var(--x)"`) — en pantalla
 * el navegador sí lo pinta bien (por eso el bug solo aparece en el PNG), pero
 * al serializar cae al negro por defecto de SVG. Solución: antes de capturar,
 * "horneamos" el color YA RESUELTO (leído con getComputedStyle, que en este
 * documento vivo sí lo calcula bien) como valor literal.
 */
function bakeSvgPaintColors(doc: Document) {
  doc.querySelectorAll<SVGElement>('circle, path, line, rect, polygon, ellipse, polyline').forEach((el) => {
    const cs = getComputedStyle(el)
    if (cs.fill && cs.fill !== 'none') el.setAttribute('fill', cs.fill)
    if (cs.stroke && cs.stroke !== 'none') el.setAttribute('stroke', cs.stroke)
  })
}

/**
 * Los íconos de la ruleta se pintan con `mask-image` (silueta recoloreada al
 * color del tema) — html-to-image no soporta mask-image y los deja en blanco
 * o con su color original. Reproducimos el mismo efecto a mano: descargamos
 * el SVG (mismo proxy same-origin que las imágenes), forzamos todos sus
 * fill/stroke al color YA RESUELTO del tema (el mismo que usaría la máscara,
 * vía `background-color` del propio elemento) y lo re-embebemos como
 * data URI en `background-image` (mask-image apagado). Se cachea por
 * URL+color porque varios premios reutilizan el mismo ícono.
 */
const iconRecolorCache = new Map<string, string>()
async function recolorMaskedIcons(doc: Document) {
  const els = [...doc.querySelectorAll<HTMLElement>('.icono-color-tema')]
  await Promise.all(
    els.map(async (el) => {
      const urlMatch = getComputedStyle(el).getPropertyValue('--icono-url').match(/url\((['"]?)(.*?)\1\)/)
      const url = urlMatch?.[2]
      if (!url) return
      const color = getComputedStyle(el).backgroundColor
      const cacheKey = `${url}|${color}`
      try {
        let dataUri = iconRecolorCache.get(cacheKey)
        if (!dataUri) {
          const res = await fetch(url)
          if (!res.ok) return
          const svgText = await res.text()
          const recolored = svgText.replace(
            /(<svg[^>]*>)/,
            `$1<style>*:not([fill="none"]){fill:${color} !important;}*:not([stroke="none"]){stroke:${color} !important;}</style>`,
          )
          dataUri = 'data:image/svg+xml;base64,' + btoa(unescape(encodeURIComponent(recolored)))
          iconRecolorCache.set(cacheKey, dataUri)
        }
        el.style.setProperty('-webkit-mask-image', 'none')
        el.style.setProperty('mask-image', 'none')
        // El color sólido del elemento solo debía verse A TRAVÉS de la
        // máscara (el "molde" del ícono) — al apagar la máscara hay que
        // apagar también el color sólido, si no queda un cuadrado lleno.
        el.style.setProperty('background-color', 'transparent', 'important')
        el.style.backgroundImage = `url("${dataUri}")`
        el.style.backgroundSize = 'contain'
        el.style.backgroundRepeat = 'no-repeat'
        el.style.backgroundPosition = 'center'
      } catch {
        // Si un ícono puntual falla, seguimos con los demás en vez de abortar.
      }
    }),
  )
}

/** ¿El preview en vivo ya llegó al estado "revelado" (premio/resultado a la
 *  vista)? Despachado por tipo — ver REGISTRY[type].isRevealed. */
function isLiveRevealed(iframe: HTMLIFrameElement | null, type: Design['type']): boolean {
  return REGISTRY[type].isRevealed(iframe)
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
export async function exportPng(iframe: HTMLIFrameElement, d: Design) {
  const revealed = isLiveRevealed(iframe, d.type)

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
    // Si el usuario ya llegó al resultado en el preview, lo reproducimos.
    if (revealed) REGISTRY[d.type].applyRevealed(cdoc)

    // html-to-image no resuelve var() en SVG ni soporta mask-image: horneamos
    // los colores ya resueltos antes de capturar (ver comentarios de cada función).
    bakeSvgPaintColors(cdoc)
    await recolorMaskedIcons(cdoc)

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

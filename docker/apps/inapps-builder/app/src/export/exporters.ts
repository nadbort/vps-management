// ============================================================================
// Exportaciones. Nada sale del navegador: todo se genera en cliente.
// ============================================================================
import { toPng } from 'html-to-image'
import { buildDocument } from '../template/build'
import type { RaspaDesign } from '../model'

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

/**
 * PNG del preview. Las imágenes de Braze vienen proxiadas (same-origin) y se
 * embeben bien; cualquier imagen de otro host que no permita CORS se sustituye
 * por un pixel transparente en vez de romper la exportación.
 */
export async function exportPng(iframe: HTMLIFrameElement, d: RaspaDesign) {
  const doc = iframe.contentDocument
  if (!doc || !doc.body) throw new Error('El preview aún no está listo')

  const opts = {
    pixelRatio: 2,
    width: iframe.clientWidth,
    height: iframe.clientHeight,
    backgroundColor: '#000000',
    cacheBust: false,
    imagePlaceholder: TRANSPARENT_PX,
  }

  // Oculta los contornos de selección/edición del editor solo durante la captura.
  const clean = doc.createElement('style')
  clean.textContent = '[data-slot],.inapp-slot-selected,[contenteditable]{outline:none !important;}'
  doc.head.appendChild(clean)

  try {
    let dataUrl: string
    try {
      dataUrl = await toPng(doc.body, opts)
    } catch (e) {
      // Reintento sin fuentes por si el embebido de @font-face falló.
      console.error('exportPng: reintentando sin fuentes tras', e)
      dataUrl = await toPng(doc.body, { ...opts, skipFonts: true })
    }
    const blob = await (await fetch(dataUrl)).blob()
    triggerDownload(blob, `${slug(d.meta.name)}.png`)
  } finally {
    clean.remove()
  }
}

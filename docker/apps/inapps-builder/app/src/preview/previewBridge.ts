// ============================================================================
// Puente con el iframe del preview (corre en el padre, mismo origen que el
// srcdoc). Engancha click-to-edit y edición inline (contenteditable).
// ============================================================================
import { handleRichKeydown, handleRichPaste } from '../utils/richtext'

export interface PreviewHandlers {
  onSelect: (slot: string) => void
  onFieldInput: (path: string, value: string) => void
}

/** contenteditable="true" (vs "plaintext-only") marca los campos "rich" —
 *  los que admiten <span> de formato aplicados por selección (ver
 *  types/estatico/catalog.ts, campo kind:'richtext'). */
function isRichEditable(el: HTMLElement): boolean {
  return el.getAttribute('contenteditable') === 'true'
}

export function attachPreview(iframe: HTMLIFrameElement, h: PreviewHandlers): () => void {
  const doc = iframe.contentDocument
  if (!doc) return () => {}

  const onClick = (e: MouseEvent) => {
    const target = e.target as HTMLElement
    if (target.closest('a')) e.preventDefault() // no navegar dentro del preview
    const slotEl = target.closest('[data-slot]') as HTMLElement | null
    if (slotEl) {
      const slot = slotEl.getAttribute('data-slot')!
      h.onSelect(slot)
      highlight(doc, slot)
    }
  }

  const onInput = (e: Event) => {
    const target = e.target as HTMLElement
    const field = target.getAttribute && target.getAttribute('data-field')
    if (field && (target as any).isContentEditable) {
      const value = isRichEditable(target) ? target.innerHTML : target.textContent ?? ''
      h.onFieldInput(field, value)
    }
  }

  // Los campos rich necesitan Enter→<br> (no partir en bloques) y pegado como
  // texto plano (no traer HTML/estilos externos) — ver utils/richtext.ts.
  const onKeyDown = (e: KeyboardEvent) => {
    const target = e.target as HTMLElement
    if (target && isRichEditable(target)) handleRichKeydown(e, doc)
  }
  const onPaste = (e: ClipboardEvent) => {
    const target = e.target as HTMLElement
    if (target && isRichEditable(target)) handleRichPaste(e, doc)
  }

  doc.addEventListener('click', onClick, true)
  doc.addEventListener('input', onInput, true)
  doc.addEventListener('keydown', onKeyDown, true)
  doc.addEventListener('paste', onPaste, true)
  return () => {
    doc.removeEventListener('click', onClick, true)
    doc.removeEventListener('input', onInput, true)
    doc.removeEventListener('keydown', onKeyDown, true)
    doc.removeEventListener('paste', onPaste, true)
  }
}

export function highlight(doc: Document | null | undefined, slot: string | null) {
  if (!doc) return
  doc.querySelectorAll('.inapp-slot-selected').forEach((el) => el.classList.remove('inapp-slot-selected'))
  if (!slot) return
  const el = doc.querySelector(`[data-slot="${slot}"]`)
  if (el) el.classList.add('inapp-slot-selected')
}

// ============================================================================
// Puente con el iframe del preview (corre en el padre, mismo origen que el
// srcdoc). Engancha click-to-edit y edición inline (contenteditable).
// ============================================================================
export interface PreviewHandlers {
  onSelect: (slot: string) => void
  onFieldInput: (path: string, value: string) => void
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
      h.onFieldInput(field, target.textContent ?? '')
    }
  }

  doc.addEventListener('click', onClick, true)
  doc.addEventListener('input', onInput, true)
  return () => {
    doc.removeEventListener('click', onClick, true)
    doc.removeEventListener('input', onInput, true)
  }
}

export function highlight(doc: Document | null | undefined, slot: string | null) {
  if (!doc) return
  doc.querySelectorAll('.inapp-slot-selected').forEach((el) => el.classList.remove('inapp-slot-selected'))
  if (!slot) return
  const el = doc.querySelector(`[data-slot="${slot}"]`)
  if (el) el.classList.add('inapp-slot-selected')
}

// ============================================================================
// Formato de texto por SELECCIÓN (estilo WYSIWYG mínimo): envolver la porción
// seleccionada de un contenteditable en un <span class="..."> en vez de que
// el modificador aplique a todo el bloque. Compartido por dos superficies de
// edición que viven en documentos distintos (por eso todo recibe `win`/`doc`
// explícitos en vez de usar el `window`/`document` global):
//   - el panel de propiedades (RichText en components/inputs.tsx), documento
//     padre de la app.
//   - la edición inline en el preview (previewBridge.ts), documento del
//     iframe del srcdoc.
// ============================================================================

/** Envuelve el contenido seleccionado dentro de `root` en un <span class>.
 *  Devuelve false si no hay selección (o no cae dentro de `root`) — el
 *  llamador solo debe re-emitir el valor si esto devuelve true. */
export function applyInlineClass(win: Window, root: HTMLElement, className: string): boolean {
  const sel = win.getSelection?.()
  if (!sel || sel.rangeCount === 0 || sel.isCollapsed) return false
  const range = sel.getRangeAt(0)
  if (!root.contains(range.commonAncestorContainer)) return false

  const doc = root.ownerDocument
  const span = doc.createElement('span')
  span.className = className
  span.appendChild(range.extractContents())
  range.insertNode(span)

  sel.removeAllRanges()
  const after = doc.createRange()
  after.setStartAfter(span)
  after.collapse(true)
  sel.addRange(after)
  return true
}

/** Quita cualquier <span> de formato de la porción seleccionada, dejando
 *  solo su texto plano. */
export function clearInlineFormatting(win: Window, root: HTMLElement): boolean {
  const sel = win.getSelection?.()
  if (!sel || sel.rangeCount === 0 || sel.isCollapsed) return false
  const range = sel.getRangeAt(0)
  if (!root.contains(range.commonAncestorContainer)) return false

  const text = range.toString()
  range.deleteContents()
  range.insertNode(root.ownerDocument.createTextNode(text))
  sel.removeAllRanges()
  return true
}

/** Enter inserta un <br> en vez de partir en bloques (<div>/<p>, el default
 *  del navegador en contenteditable=true) — el contenido debe seguir siendo
 *  inline puro porque vive dentro de un <span>, que no admite hijos de bloque.
 *  Ctrl/Cmd+B/I/U se bloquean: el único formato permitido es el de los
 *  botones del toolbar (evita que el navegador meta <b>/<i>/<u> por su cuenta). */
export function handleRichKeydown(e: KeyboardEvent, doc: Document): void {
  if (e.key === 'Enter') {
    e.preventDefault()
    doc.execCommand('insertLineBreak')
    return
  }
  const mod = e.ctrlKey || e.metaKey
  if (mod && ['b', 'i', 'u'].includes(e.key.toLowerCase())) {
    e.preventDefault()
  }
}

/** Fuerza pegar como texto plano — evita traer estilos/HTML arbitrarios de
 *  fuera (Word, otra página, etc.) que romperían la salida controlada. */
export function handleRichPaste(e: ClipboardEvent, doc: Document): void {
  e.preventDefault()
  const text = e.clipboardData?.getData('text/plain') ?? ''
  doc.execCommand('insertText', false, text)
}

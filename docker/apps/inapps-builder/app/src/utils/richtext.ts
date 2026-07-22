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

/** `extractContents()`/`deleteContents()` dejan nodos de texto VACÍOS como
 *  residuo (el spec los recorta a '' en vez de quitarlos — ver comentario de
 *  `escapeToRoot`). Son invisibles mientras cuelgan sueltos, pero al mover
 *  elementos completos entre niveles (como hace `escapeToRoot`) terminan
 *  arrastrando `<span>` vacíos al resultado — no afectan lo que se ve, pero
 *  ensucian el HTML exportado. Se podan de raíz tras cada mutación. */
function pruneEmpty(node: Node): void {
  for (const child of Array.from(node.childNodes)) {
    if (child.nodeType === Node.ELEMENT_NODE) pruneEmpty(child)
    if (child.nodeType === Node.TEXT_NODE && (child as Text).data === '') {
      node.removeChild(child)
    } else if (
      child.nodeType === Node.ELEMENT_NODE &&
      (child as Element).tagName === 'SPAN' &&
      child.childNodes.length === 0
    ) {
      node.removeChild(child)
    }
  }
}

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
  pruneEmpty(root)

  sel.removeAllRanges()
  const after = doc.createRange()
  after.setStartAfter(span)
  after.collapse(true)
  sel.addRange(after)
  return true
}

/** Reexpresa un punto (container, offset) — posiblemente anidado dentro de
 *  varios <span> de formato — como el punto equivalente directamente hijo de
 *  `root`, DIVIDIENDO cada elemento ancestro en el límite: lo que queda antes
 *  se preserva formateado en el elemento original; lo que queda después pasa
 *  a un clon hermano (con las mismas clases). Sin esto, `Range.insertNode()`
 *  reinserta el contenido nuevo dentro del span más cercano al punto — por
 *  eso "Quitar formato" no alcanza a escapar de un <span> que envuelve
 *  exactamente la selección (o algo más grande que ella). */
function escapeToRoot(root: HTMLElement, container: Node, offset: number): { container: Node; offset: number } {
  let node = container
  let off = offset

  // Primero expresa el punto a nivel de ELEMENTO (partiendo el nodo de texto
  // si el punto cae en medio de uno), para tratar todo lo demás uniforme.
  if (node.nodeType === Node.TEXT_NODE) {
    const text = node as Text
    const parent = text.parentNode!
    if (off > 0 && off < text.data.length) text.splitText(off)
    const after = off === 0 ? text : (text.nextSibling as Node | null)
    off = after ? Array.prototype.indexOf.call(parent.childNodes, after) : parent.childNodes.length
    node = parent
  }

  while (node !== root) {
    const el = node as HTMLElement
    const parent = el.parentNode!
    const elIndex = Array.prototype.indexOf.call(parent.childNodes, el)

    if (off >= el.childNodes.length) {
      off = elIndex + 1 // nada que preservar "después" en este nivel
    } else if (off <= 0) {
      off = elIndex // nada que preservar "antes" en este nivel
    } else {
      const clone = el.cloneNode(false) as HTMLElement
      while (el.childNodes.length > off) clone.appendChild(el.childNodes[off])
      parent.insertBefore(clone, el.nextSibling)
      off = elIndex + 1
    }
    node = parent
  }

  return { container: node, offset: off }
}

/** Quita cualquier formato (color y/o peso) de la porción seleccionada,
 *  dejando solo su texto plano — incluso si la selección coincide
 *  exactamente con uno o más <span> anidados (el caso más común: re-
 *  seleccionar la misma palabra para deshacer el estilo aplicado). */
export function clearInlineFormatting(win: Window, root: HTMLElement): boolean {
  const sel = win.getSelection?.()
  if (!sel || sel.rangeCount === 0 || sel.isCollapsed) return false
  const range = sel.getRangeAt(0)
  if (!root.contains(range.commonAncestorContainer)) return false

  const doc = root.ownerDocument
  const text = range.toString()
  if (!text) return false

  range.deleteContents()
  const { container, offset } = escapeToRoot(root, range.startContainer, range.startOffset)

  const insertAt = doc.createRange()
  insertAt.setStart(container, offset)
  insertAt.collapse(true)
  const textNode = doc.createTextNode(text)
  insertAt.insertNode(textNode)
  pruneEmpty(root)

  sel.removeAllRanges()
  const after = doc.createRange()
  after.setStartAfter(textNode)
  after.collapse(true)
  sel.addRange(after)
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

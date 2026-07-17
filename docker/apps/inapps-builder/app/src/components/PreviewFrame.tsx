import { useEffect, useRef } from 'react'
import { useDroppable } from '@dnd-kit/core'
import { useBuilder } from '../store/store'
import { useUI } from '../store/ui'
import { buildDocument } from '../template/build'
import { attachPreview, highlight } from '../preview/previewBridge'

export function PreviewFrame() {
  const design = useBuilder((s) => s.design)
  const editOrigin = useBuilder((s) => s.editOrigin)
  const selectedSlot = useBuilder((s) => s.selectedSlot)
  const select = useBuilder((s) => s.select)
  const setFieldValue = useBuilder((s) => s.setFieldValue)
  const nonce = useUI((s) => s.previewNonce)
  const iframeRef = useRef<HTMLIFrameElement>(null)
  const detachRef = useRef<() => void>(() => {})

  const { setNodeRef, isOver } = useDroppable({ id: 'preview-drop' })

  // Reconstruye el srcdoc solo cuando el cambio NO viene de edición inline
  // (esa ya está reflejada en el DOM del iframe; reconstruir perdería el cursor).
  useEffect(() => {
    if (editOrigin === 'iframe') return
    const t = setTimeout(() => {
      const iframe = iframeRef.current
      if (iframe) iframe.srcdoc = buildDocument(design, 'preview')
    }, 250)
    return () => clearTimeout(t)
  }, [design, nonce, editOrigin])

  // Al cargar el iframe: engancha click-to-edit + edición inline y re-marca selección.
  const handleLoad = () => {
    const iframe = iframeRef.current
    if (!iframe) return
    detachRef.current()
    detachRef.current = attachPreview(iframe, {
      onSelect: (slot) => select(slot as any),
      onFieldInput: (path, value) => setFieldValue(path, value, 'iframe'),
    })
    highlight(iframe.contentDocument, selectedSlot)
  }

  // Cambia el resaltado sin reconstruir cuando cambia la selección.
  useEffect(() => {
    highlight(iframeRef.current?.contentDocument, selectedSlot)
  }, [selectedSlot])

  useEffect(() => () => detachRef.current(), [])

  return (
    <div className="preview-stage" ref={setNodeRef} data-over={isOver}>
      <div className="phone">
        <iframe
          ref={iframeRef}
          title="Vista previa del in-app"
          className="preview-iframe"
          onLoad={handleLoad}
          sandbox="allow-scripts allow-same-origin"
        />
        {isOver && <div className="drop-hint">Suelta para aplicar al diseño</div>}
      </div>
    </div>
  )
}

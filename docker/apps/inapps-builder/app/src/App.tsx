import { useEffect } from 'react'
import {
  DndContext,
  PointerSensor,
  useSensor,
  useSensors,
  type DragEndEvent,
} from '@dnd-kit/core'
import { Toolbar } from './components/Toolbar'
import { LibraryPanel } from './components/LibraryPanel'
import { PreviewFrame } from './components/PreviewFrame'
import { PropertiesPanel } from './components/PropertiesPanel'
import { DesignsModal } from './components/DesignsModal'
import { Dashboard } from './components/Dashboard'
import { useBuilder, useTemporal } from './store/store'
import { useUI } from './store/ui'
import { findChild } from './model'
import { listDesigns, loadDesign } from './store/persistence'

export default function App() {
  const setHeaderVariant = useBuilder((s) => s.setHeaderVariant)
  const setDealType = useBuilder((s) => s.setDealType)
  const addContainer = useBuilder((s) => s.addContainer)
  const addLooseFooter = useBuilder((s) => s.addLooseFooter)
  const addComponent = useBuilder((s) => s.addComponent)
  const moveNode = useBuilder((s) => s.moveNode)
  const moveChild = useBuilder((s) => s.moveChild)
  const moveChildToContainer = useBuilder((s) => s.moveChildToContainer)
  const select = useBuilder((s) => s.select)
  const replaceDesign = useBuilder((s) => s.replaceDesign)
  const toasts = useUI((s) => s.toasts)
  const dismiss = useUI((s) => s.dismiss)
  const pushToast = useUI((s) => s.toast)
  const view = useUI((s) => s.view)
  const setView = useUI((s) => s.setView)
  const { undo, redo } = useTemporal()

  const sensors = useSensors(useSensor(PointerSensor, { activationConstraint: { distance: 5 } }))

  // Carga inicial: si hay diseños guardados, abre el más reciente; si no,
  // arranca en el dashboard para que el usuario elija el tipo de inapp.
  useEffect(() => {
    const idx = listDesigns()
    if (idx.length) {
      const d = loadDesign(idx[0].id)
      if (d) {
        replaceDesign(d)
        setView('builder')
        return
      }
    }
    setView('dashboard')
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [])

  // Eventos de Braze emitidos por el stub del preview → toast.
  useEffect(() => {
    const onMsg = (e: MessageEvent) => {
      if (e.data && e.data.__inapp === 'braze') {
        const [method, ...rest] = e.data.args as any[]
        if (method === 'logCustomEvent') pushToast(`Braze · evento "${rest[0]}"`, 'info')
        else if (method === 'closeMessage') pushToast('Braze · closeMessage()', 'info')
      }
    }
    window.addEventListener('message', onMsg)
    return () => window.removeEventListener('message', onMsg)
  }, [pushToast])

  // Atajos de teclado para undo/redo.
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === 'z') {
        e.preventDefault()
        e.shiftKey ? redo() : undo()
      } else if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === 'y') {
        e.preventDefault()
        redo()
      }
    }
    window.addEventListener('keydown', onKey)
    return () => window.removeEventListener('keydown', onKey)
  }, [undo, redo])

  const onDragEnd = (e: DragEndEvent) => {
    const data = e.active.data.current as any
    if (!data) return
    const over = e.over
    const overData = over?.data.current as any
    const overId = over?.id
    const design = useBuilder.getState().design as any
    const nodes = (design.nodes ?? []) as any[]

    // Índice de nivel superior donde insertar un contenedor/footer según el
    // 'over' (antes de ese nodo); undefined → añadir al final.
    const nodeInsertIndex = (): number | undefined => {
      if (overData?.drop === 'node') {
        const i = nodes.findIndex((n) => n.id === overData.nodeId)
        return i >= 0 ? i : undefined
      }
      if (overData?.drop === 'child') {
        const loc = findChild(design, overData.blockId)
        return loc ? loc.containerIndex : undefined
      }
      return undefined
    }

    // Contenedor destino para un componente según el 'over'.
    const containerFromOver = (): string | null => {
      if (overData?.drop === 'node' && overData.role === 'container') return overData.nodeId as string
      if (overData?.drop === 'child') {
        const loc = findChild(design, overData.blockId)
        return loc ? nodes[loc.containerIndex].id : null
      }
      return null
    }

    switch (data.type) {
      case 'palette-container':
        addContainer(data.padding, nodeInsertIndex())
        return
      case 'palette-footer':
        addLooseFooter(nodeInsertIndex())
        return
      case 'palette-component':
        // Contenedor bajo el cursor, o el activo (preview/sin destino explícito).
        addComponent(data.kind, containerFromOver() ?? undefined)
        return
      case 'layer-node':
        if (overData?.drop === 'node') {
          const from = nodes.findIndex((n) => n.id === data.id)
          const to = nodes.findIndex((n) => n.id === overData.nodeId)
          if (from >= 0 && to >= 0 && from !== to) moveNode(from, to)
        }
        return
      case 'layer-child': {
        if (overData?.drop === 'child') {
          const src = findChild(design, data.id)
          const tgt = findChild(design, overData.blockId)
          if (!src || !tgt) return
          if (src.containerIndex === tgt.containerIndex) {
            moveChild(nodes[tgt.containerIndex].id, src.childIndex, tgt.childIndex)
          } else {
            moveChildToContainer(data.id, nodes[tgt.containerIndex].id, tgt.childIndex)
          }
        } else if (overData?.drop === 'node' && overData.role === 'container') {
          moveChildToContainer(data.id, overData.nodeId)
        }
        return
      }
    }

    // --- Raspa y Gana: aplicar variante al soltar en el preview ---
    if (overId !== 'preview-drop' || !data.id) return
    if (data.kind === 'header') {
      setHeaderVariant(data.id)
      select('header')
    } else if (data.kind === 'deal') {
      setDealType(data.id)
      select('deal')
    }
  }

  if (view === 'dashboard') {
    return (
      <div className="app">
        <Dashboard />
        <div className="toast-stack">
          {toasts.map((t) => (
            <div key={t.id} className={`toast toast-${t.kind}`} onClick={() => dismiss(t.id)}>
              {t.msg}
            </div>
          ))}
        </div>
      </div>
    )
  }

  return (
    <DndContext sensors={sensors} onDragEnd={onDragEnd}>
      <div className="app">
        <Toolbar />
        <main className="workspace">
          <LibraryPanel />
          <PreviewFrame />
          <PropertiesPanel />
        </main>
        <DesignsModal />
        <div className="toast-stack">
          {toasts.map((t) => (
            <div key={t.id} className={`toast toast-${t.kind}`} onClick={() => dismiss(t.id)}>
              {t.msg}
            </div>
          ))}
        </div>
      </div>
    </DndContext>
  )
}

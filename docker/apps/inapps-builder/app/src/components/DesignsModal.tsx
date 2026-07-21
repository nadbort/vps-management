import { useEffect, useState } from 'react'
import { useBuilder } from '../store/store'
import { useUI } from '../store/ui'
import { deleteDesign, listDesigns, loadDesign, saveDesign, type DesignIndexEntry } from '../store/persistence'
import { uid } from '../model'
import { REGISTRY } from '../types/registry'

export function DesignsModal() {
  const open = useUI((s) => s.designsOpen)
  const setOpen = useUI((s) => s.setDesignsOpen)
  const setView = useUI((s) => s.setView)
  const toast = useUI((s) => s.toast)
  const design = useBuilder((s) => s.design)
  const replaceDesign = useBuilder((s) => s.replaceDesign)
  const [entries, setEntries] = useState<DesignIndexEntry[]>([])

  const refresh = () => setEntries(listDesigns())
  useEffect(() => {
    if (open) refresh()
  }, [open])

  if (!open) return null

  const openDesign = (id: string) => {
    const d = loadDesign(id)
    if (!d) return toast('No se pudo abrir el diseño', 'err')
    replaceDesign(d)
    setOpen(false)
  }

  const duplicate = (id: string) => {
    const d = loadDesign(id)
    if (!d) return
    d.meta.id = uid()
    d.meta.name = d.meta.name + ' (copia)'
    saveDesign(d)
    refresh()
    toast('Diseño duplicado')
  }

  const remove = (id: string, name: string) => {
    if (!confirm(`¿Eliminar "${name}"? Esta acción no se puede deshacer.`)) return
    deleteDesign(id)
    refresh()
    if (design.meta.id === id) {
      setOpen(false)
      setView('dashboard')
    }
  }

  const createNew = () => {
    setOpen(false)
    setView('dashboard')
  }

  return (
    <div className="modal-backdrop" onClick={() => setOpen(false)}>
      <div className="modal" onClick={(e) => e.stopPropagation()}>
        <div className="modal-head">
          <h2>Mis diseños</h2>
          <button className="btn" onClick={() => setOpen(false)}>
            ✕
          </button>
        </div>
        <button className="btn btn-primary" onClick={createNew}>
          + Nuevo diseño
        </button>
        <ul className="design-list">
          {entries.length === 0 && <li className="empty">Aún no has guardado diseños.</li>}
          {entries.map((e) => (
            <li key={e.id} className={e.id === design.meta.id ? 'is-current' : ''}>
              <div className="design-meta" onClick={() => openDesign(e.id)}>
                <span className="design-name">{e.name}</span>
                <span className="design-sub">
                  {REGISTRY[e.type as keyof typeof REGISTRY]?.label ?? e.type} · {e.theme} · {new Date(e.updatedAt).toLocaleString()}
                </span>
              </div>
              <div className="design-actions">
                <button className="btn btn-sm" onClick={() => openDesign(e.id)}>
                  Abrir
                </button>
                <button className="btn btn-sm" onClick={() => duplicate(e.id)}>
                  Duplicar
                </button>
                <button className="btn btn-sm btn-danger" onClick={() => remove(e.id, e.name)}>
                  Eliminar
                </button>
              </div>
            </li>
          ))}
        </ul>
      </div>
    </div>
  )
}

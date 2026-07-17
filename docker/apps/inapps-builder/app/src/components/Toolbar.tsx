import { useRef, useState } from 'react'
import { useBuilder, useTemporal } from '../store/store'
import { useUI } from '../store/ui'
import {
  copyHtmlToClipboard,
  downloadHtml,
  exportJson,
  exportPng,
  readJsonFile,
} from '../export/exporters'
import { importDesign, saveDesign } from '../store/persistence'

export function Toolbar() {
  const design = useBuilder((s) => s.design)
  const mutate = useBuilder((s) => s.mutate)
  const newDesign = useBuilder((s) => s.newDesign)
  const replaceDesign = useBuilder((s) => s.replaceDesign)
  const saveStatus = useBuilder((s) => s.saveStatus)
  const { canUndo, canRedo, undo, redo } = useTemporal()
  const { toast, setDesignsOpen, bumpPreview } = useUI()
  const [menuOpen, setMenuOpen] = useState(false)
  const fileRef = useRef<HTMLInputElement>(null)

  const doCopy = async () => {
    try {
      const kb = await copyHtmlToClipboard(design)
      toast(`HTML copiado (${kb} KB). Pégalo en Braze › Custom Code.`)
    } catch {
      toast('No se pudo copiar al portapapeles', 'err')
    }
    setMenuOpen(false)
  }

  const doPng = async () => {
    setMenuOpen(false)
    const iframe = document.querySelector('iframe.preview-iframe') as HTMLIFrameElement | null
    if (!iframe) return toast('El preview no está listo', 'err')
    try {
      toast('Generando PNG…', 'info')
      await exportPng(iframe, design)
    } catch (e: any) {
      toast(e.message ?? 'No se pudo generar el PNG', 'err')
    }
  }

  const onImportFile = async (file: File) => {
    try {
      const raw = await readJsonFile(file)
      const imported = importDesign(raw)
      imported.meta.id = crypto.randomUUID ? crypto.randomUUID() : imported.meta.id + '-copy'
      imported.meta.name = imported.meta.name + ' (importado)'
      saveDesign(imported)
      replaceDesign(imported)
      toast('Diseño importado')
    } catch (e: any) {
      toast('JSON inválido: ' + (e.message ?? e), 'err')
    }
  }

  return (
    <header className="toolbar">
      <div className="brand">🎟️ In-App Builder</div>

      <input
        className="name-input"
        value={design.meta.name}
        onChange={(e) => mutate((d) => (d.meta.name = e.target.value))}
        aria-label="Nombre del diseño"
      />

      <span className={`save-badge save-${saveStatus}`}>
        {saveStatus === 'saving' && 'Guardando…'}
        {saveStatus === 'saved' && 'Guardado ✓'}
        {saveStatus === 'error' && 'Error al guardar'}
        {saveStatus === 'idle' && ' '}
      </span>

      <div className="spacer" />

      <button className="btn" disabled={!canUndo} onClick={undo} title="Deshacer (Ctrl+Z)">
        ↶
      </button>
      <button className="btn" disabled={!canRedo} onClick={redo} title="Rehacer (Ctrl+Shift+Z)">
        ↷
      </button>
      <button className="btn" onClick={bumpPreview} title="Reiniciar el raspado en el preview">
        Reiniciar raspado
      </button>
      <button className="btn" onClick={() => setDesignsOpen(true)}>
        Mis diseños
      </button>
      <button className="btn" onClick={newDesign}>
        Nuevo
      </button>

      <button className="btn" onClick={() => fileRef.current?.click()}>
        Importar
      </button>

      <div className="menu-wrap">
        <button className="btn btn-primary" onClick={() => setMenuOpen((o) => !o)}>
          Exportar ▾
        </button>
        {menuOpen && (
          <div className="menu" onMouseLeave={() => setMenuOpen(false)}>
            <button onClick={doCopy}>Copiar HTML (para Braze)</button>
            <button
              onClick={() => {
                downloadHtml(design)
                setMenuOpen(false)
              }}
            >
              Descargar .html
            </button>
            <button
              onClick={() => {
                exportJson(design)
                setMenuOpen(false)
              }}
            >
              Exportar diseño (.json)
            </button>
            <button onClick={doPng}>Exportar imagen (.png)</button>
          </div>
        )}
      </div>

      <input
        ref={fileRef}
        type="file"
        accept="application/json,.json"
        hidden
        onChange={(e) => {
          const f = e.target.files?.[0]
          if (f) onImportFile(f)
          e.target.value = ''
        }}
      />
    </header>
  )
}

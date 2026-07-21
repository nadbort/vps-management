import { useBuilder } from '../store/store'
import { useUI } from '../store/ui'
import { saveDesign } from '../store/persistence'
import { TYPE_LIST } from '../types/registry'

export function Dashboard() {
  const replaceDesign = useBuilder((s) => s.replaceDesign)
  const setView = useUI((s) => s.setView)
  const toast = useUI((s) => s.toast)

  const pick = (id: (typeof TYPE_LIST)[number]['id']) => {
    const def = TYPE_LIST.find((t) => t.id === id)!
    const design = def.createDesign()
    saveDesign(design)
    replaceDesign(design)
    setView('builder')
    toast(`Nuevo diseño de ${def.label}`)
  }

  return (
    <div className="dashboard">
      <div className="dashboard-inner">
        <h1>¿Qué in-app quieres crear?</h1>
        <p className="dashboard-sub">Elige un tipo para empezar a editarlo visualmente.</p>
        <div className="dashboard-grid">
          {TYPE_LIST.map((t) => (
            <button key={t.id} className="dashboard-card" onClick={() => pick(t.id)}>
              <div className="dashboard-card-icon">{t.icon}</div>
              <h2>{t.label}</h2>
              <p>{t.description}</p>
            </button>
          ))}
        </div>
      </div>
    </div>
  )
}

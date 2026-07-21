import type { ReactNode } from 'react'
import { useDraggable } from '@dnd-kit/core'
import { useBuilder } from '../store/store'
import { componentsOfKind, type Design, type RaspaDesign } from '../model'
import { MASTER_META } from '../template/build'
import {
  LAYOUTS,
  OVERLAY_POSITIONS,
  OVERLAY_INTENSITIES,
  THEMES_FALLBACK,
  type ComponentDef,
} from '../template/manifests'

const themes = MASTER_META.themes?.length ? MASTER_META.themes : THEMES_FALLBACK

function DraggableCard({
  comp,
  active,
  onClick,
}: {
  comp: ComponentDef
  active: boolean
  onClick: () => void
}) {
  const { attributes, listeners, setNodeRef, isDragging } = useDraggable({
    id: `lib-${comp.id}`,
    data: { kind: comp.kind, id: comp.id },
  })
  return (
    <button
      ref={setNodeRef}
      {...listeners}
      {...attributes}
      onClick={onClick}
      className={`lib-card${active ? ' is-active' : ''}${isDragging ? ' is-dragging' : ''}`}
      title="Clic para aplicar · arrastra al preview"
    >
      <span className="lib-card-dot" />
      {comp.label}
    </button>
  )
}

function RaspaGanaSections({ design }: { design: RaspaDesign }) {
  const setHeaderVariant = useBuilder((s) => s.setHeaderVariant)
  const setDealType = useBuilder((s) => s.setDealType)
  const select = useBuilder((s) => s.select)

  return (
    <>
      <Section title="Header">
        <div className="card-grid">
          {componentsOfKind('header').map((c) => (
            <DraggableCard
              key={c.id}
              comp={c}
              active={design.header.componentId === c.id}
              onClick={() => {
                setHeaderVariant(c.id)
                select('header')
              }}
            />
          ))}
        </div>
      </Section>

      <Section title="Tipo de deal">
        <div className="card-grid">
          {componentsOfKind('deal').map((c) => (
            <DraggableCard
              key={c.id}
              comp={c}
              active={design.deal.componentId === c.id}
              onClick={() => {
                setDealType(c.id)
                select('deal')
              }}
            />
          ))}
        </div>
      </Section>
    </>
  )
}

export function LibraryPanel() {
  const design = useBuilder((s) => s.design)
  const mutate = useBuilder((s) => s.mutate)

  const set = (fn: (d: Design) => void) => mutate(fn)

  return (
    <aside className="panel library">
      {design.type === 'raspa-gana' ? (
        <RaspaGanaSections design={design} />
      ) : (
        <Section title="Ruleta">
          <p className="prop-hint">
            La ruleta es una plantilla fija (rueda + 4 premios). Edita su contenido desde el panel de la derecha.
          </p>
        </Section>
      )}

      <Section title="Tema">
        <div className="chip-grid">
          {themes.map((t) => (
            <button
              key={t}
              className={`chip${design.theme === t ? ' is-active' : ''}`}
              onClick={() => set((d) => (d.theme = t))}
            >
              {t}
            </button>
          ))}
        </div>
      </Section>

      <Section title="Posición">
        <SelectRow
          value={design.layout}
          options={LAYOUTS}
          onChange={(v) => set((d) => (d.layout = v))}
        />
      </Section>

      <Section title="Overlay (oscurecido)">
        <SelectRow
          value={design.overlay.position}
          options={OVERLAY_POSITIONS}
          onChange={(v) => set((d) => (d.overlay.position = v))}
        />
        {design.overlay.position !== 'none' && (
          <SelectRow
            value={design.overlay.intensity}
            options={OVERLAY_INTENSITIES}
            onChange={(v) => set((d) => (d.overlay.intensity = v))}
          />
        )}
      </Section>

      <Section title="Extras">
        <label className="check">
          <input
            type="checkbox"
            checked={design.cintillo}
            onChange={(e) => set((d) => (d.cintillo = e.target.checked))}
          />
          Mostrar cintillo (franja superior)
        </label>
        <label className="check">
          <input
            type="checkbox"
            checked={design.closeButton}
            onChange={(e) => set((d) => (d.closeButton = e.target.checked))}
          />
          Botón de cerrar (X)
        </label>
      </Section>
    </aside>
  )
}

function Section({ title, children }: { title: string; children: ReactNode }) {
  return (
    <section className="lib-section">
      <h3>{title}</h3>
      {children}
    </section>
  )
}

function SelectRow({
  value,
  options,
  onChange,
}: {
  value: string
  options: { value: string; label: string }[]
  onChange: (v: string) => void
}) {
  return (
    <select className="select" value={value} onChange={(e) => onChange(e.target.value)}>
      {options.map((o) => (
        <option key={o.value} value={o.value}>
          {o.label}
        </option>
      ))}
    </select>
  )
}

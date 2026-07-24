import type { MouseEvent, ReactNode } from 'react'
import { useDraggable, useDroppable } from '@dnd-kit/core'
import { useBuilder } from '../store/store'
import { useUI } from '../store/ui'
import { componentsOfKind, containerLabel, type Design, type RaspaDesign, type EstaticoDesign, type Block } from '../model'
import { MASTER_META } from '../template/build'
import {
  LAYOUTS,
  OVERLAY_POSITIONS,
  OVERLAY_INTENSITIES,
  THEMES_FALLBACK,
  type ComponentDef,
} from '../template/manifests'
import { CATEGORIES, CATALOG_BY_ID, blocksInCategory } from '../types/estatico/catalog'
import { Url } from './inputs'

const themes = MASTER_META.themes?.length ? MASTER_META.themes : THEMES_FALLBACK

const CONTAINER_OPTIONS = [
  { padding: 'contenedor-padding-centrado', label: 'Contenedor · centrado' },
  { padding: 'contenedor-padding-izquierda', label: 'Contenedor · izquierda' },
  { padding: 'contenedor-no-padding', label: 'Contenedor · full-bleed' },
]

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

// ============================================================================
// Inapp estático: paleta (contenedores / componentes / footer) + árbol de capas
// ============================================================================

/** Card genérica arrastrable de la paleta. */
function PaletteCard({
  dndId,
  data,
  label,
  onClick,
}: {
  dndId: string
  data: Record<string, unknown>
  label: string
  onClick: () => void
}) {
  const { attributes, listeners, setNodeRef, isDragging } = useDraggable({ id: dndId, data })
  return (
    <button
      ref={setNodeRef}
      {...listeners}
      {...attributes}
      onClick={onClick}
      className={`lib-card${isDragging ? ' is-dragging' : ''}`}
      title="Clic para añadir · arrastra al preview o a la lista de capas"
    >
      <span className="lib-card-dot" />
      {label}
    </button>
  )
}

function EstaticoPalette() {
  const addContainer = useBuilder((s) => s.addContainer)
  const addComponent = useBuilder((s) => s.addComponent)
  const addLooseFooter = useBuilder((s) => s.addLooseFooter)
  const toast = useUI((s) => s.toast)

  const addComp = (kind: string) => {
    if (!addComponent(kind)) {
      toast('No se pudo agregar aquí: agrega/selecciona un contenedor, o revisa que el grupo lo permita', 'err')
    }
  }

  return (
    <>
      <Section title="Contenedores">
        <p className="prop-hint">Empieza aquí: arrastra un contenedor al canvas. Dentro irán los componentes.</p>
        <div className="card-grid">
          {CONTAINER_OPTIONS.map((c) => (
            <PaletteCard
              key={c.padding}
              dndId={`palette-container-${c.padding}`}
              data={{ type: 'palette-container', padding: c.padding }}
              label={c.label}
              onClick={() => addContainer(c.padding)}
            />
          ))}
        </div>
      </Section>

      <Section title="Componentes">
        <p className="prop-hint">Van dentro del contenedor seleccionado (o el último). Clic para añadir.</p>
        {CATEGORIES.map((cat) => {
          const blocks = blocksInCategory(cat.key).filter((b) => b.id !== 'footer')
          if (!blocks.length) return null
          return (
            <div key={cat.key} className="lib-subsection">
              <h4>{cat.label}</h4>
              <div className="card-grid">
                {blocks.map((b) => (
                  <PaletteCard
                    key={b.id}
                    dndId={`palette-comp-${b.id}`}
                    data={{ type: 'palette-component', kind: b.id }}
                    label={b.label}
                    onClick={() => addComp(b.id)}
                  />
                ))}
              </div>
            </div>
          )
        })}
      </Section>

      <Section title="Footer (independiente)">
        <p className="prop-hint">El footer no vive dentro de un contenedor: es un bloque de nivel superior.</p>
        <div className="card-grid">
          <PaletteCard
            dndId="palette-footer"
            data={{ type: 'palette-footer' }}
            label={CATALOG_BY_ID['footer']?.label ?? 'Footer'}
            onClick={() => addLooseFooter()}
          />
        </div>
      </Section>
    </>
  )
}

/** Botonera compartida por las filas de capa (subir/bajar/duplicar/borrar). */
function RowActions({
  onUp,
  onDown,
  onDup,
  onDelete,
  upDisabled,
  downDisabled,
}: {
  onUp: () => void
  onDown: () => void
  onDup?: () => void
  onDelete: () => void
  upDisabled: boolean
  downDisabled: boolean
}) {
  const stop = (fn: () => void) => (e: MouseEvent) => {
    e.stopPropagation()
    fn()
  }
  return (
    <span className="layer-actions">
      <button className="layer-btn" title="Subir" disabled={upDisabled} onClick={stop(onUp)}>↑</button>
      <button className="layer-btn" title="Bajar" disabled={downDisabled} onClick={stop(onDown)}>↓</button>
      {onDup && (
        <button className="layer-btn" title="Duplicar" onClick={stop(onDup)}>⧉</button>
      )}
      <button className="layer-btn layer-btn-danger" title="Eliminar" onClick={stop(onDelete)}>✕</button>
    </span>
  )
}

/** Fila de un bloque hijo, a cualquier profundidad: un átomo/molécula/organismo
 *  normal, o un bloque-GRUPO (p.ej. "Grupo de texto") que a su vez muestra sus
 *  propios hijos anidados debajo. `parentId` es el contenedor o grupo dueño
 *  de este array de hijos (lo que reciben moveChild/RowActions). */
function BlockRow({
  block,
  parentId,
  index,
  siblingsLength,
}: {
  block: Block
  parentId: string
  index: number
  siblingsLength: number
}) {
  const selectedSlot = useBuilder((s) => s.selectedSlot)
  const select = useBuilder((s) => s.select)
  const moveChild = useBuilder((s) => s.moveChild)
  const removeChild = useBuilder((s) => s.removeChild)
  const duplicateChild = useBuilder((s) => s.duplicateChild)
  const def = CATALOG_BY_ID[block.kind]
  const isGroup = !!def?.isGroup

  const drag = useDraggable({ id: `child-drag-${block.id}`, data: { type: 'layer-child', id: block.id } })
  // Un grupo es droppable como "entra en este grupo" (igual que un
  // contenedor); un bloque normal es droppable como "al lado de este bloque".
  const drop = useDroppable(
    isGroup
      ? { id: `node-drop-${block.id}`, data: { drop: 'node', nodeId: block.id, role: 'group' } }
      : { id: `child-drop-${block.id}`, data: { drop: 'child', blockId: block.id } },
  )

  return (
    <div className="layer-node">
      <div
        ref={drop.setNodeRef}
        className={`layer-row layer-child${isGroup ? ' layer-node-head' : ''}${selectedSlot === block.id ? ' is-active' : ''}${drop.isOver ? ' is-drop' : ''}${drag.isDragging ? ' is-dragging' : ''}`}
        onClick={() => select(block.id)}
      >
        <span
          ref={drag.setNodeRef}
          {...drag.listeners}
          {...drag.attributes}
          className="layer-handle"
          title="Arrastra para reordenar o mover a otro contenedor/grupo"
          onClick={(e) => e.stopPropagation()}
        >
          ⠿
        </span>
        <span className="layer-label">{def?.label ?? block.kind}</span>
        <RowActions
          upDisabled={index === 0}
          downDisabled={index === siblingsLength - 1}
          onUp={() => moveChild(parentId, index, index - 1)}
          onDown={() => moveChild(parentId, index, index + 1)}
          onDup={() => duplicateChild(block.id)}
          onDelete={() => removeChild(block.id)}
        />
      </div>

      {isGroup && (
        <div className="layer-children">
          {(block.children ?? []).length === 0 ? (
            <p className="layer-empty">Vacío — arrastra o añade átomos.</p>
          ) : (
            block.children!.map((c, j) => (
              <BlockRow key={c.id} block={c} parentId={block.id} index={j} siblingsLength={block.children!.length} />
            ))
          )}
        </div>
      )}
    </div>
  )
}

function NodeRow({ design, index }: { design: EstaticoDesign; index: number }) {
  const node = design.nodes[index]
  const selectedSlot = useBuilder((s) => s.selectedSlot)
  const select = useBuilder((s) => s.select)
  const moveNode = useBuilder((s) => s.moveNode)
  const removeNode = useBuilder((s) => s.removeNode)
  const total = design.nodes.length

  const drag = useDraggable({ id: `node-drag-${node.id}`, data: { type: 'layer-node', id: node.id } })
  const drop = useDroppable({
    id: `node-drop-${node.id}`,
    data: { drop: 'node', nodeId: node.id, role: node.role },
  })

  const isContainerNode = node.role === 'container'
  const selfSelected = isContainerNode ? selectedSlot === node.id : selectedSlot === node.block.id
  const label = isContainerNode ? containerLabel(node) : 'Footer (independiente)'

  return (
    <div className="layer-node">
      <div
        ref={drop.setNodeRef}
        className={`layer-row layer-node-head${selfSelected ? ' is-active' : ''}${drop.isOver ? ' is-drop' : ''}${drag.isDragging ? ' is-dragging' : ''}`}
        onClick={() => select(isContainerNode ? node.id : node.block.id)}
      >
        <span
          ref={drag.setNodeRef}
          {...drag.listeners}
          {...drag.attributes}
          className="layer-handle"
          title="Arrastra para reordenar"
          onClick={(e) => e.stopPropagation()}
        >
          ⠿
        </span>
        <span className="layer-label">{label}</span>
        <RowActions
          upDisabled={index === 0}
          downDisabled={index === total - 1}
          onUp={() => moveNode(index, index - 1)}
          onDown={() => moveNode(index, index + 1)}
          onDelete={() => removeNode(node.id)}
        />
      </div>

      {isContainerNode && (
        <div className="layer-children">
          {node.children.length === 0 ? (
            <p className="layer-empty">Vacío — arrastra o añade componentes.</p>
          ) : (
            node.children.map((c, j) => (
              <BlockRow key={c.id} block={c} parentId={node.id} index={j} siblingsLength={node.children.length} />
            ))
          )}
        </div>
      )}
    </div>
  )
}

function EstaticoSections({ design }: { design: EstaticoDesign }) {
  return (
    <>
      <EstaticoPalette />
      <Section title={`Capas (${design.nodes.length})`}>
        {design.nodes.length === 0 ? (
          <p className="prop-hint">Aún no hay nada. Empieza arrastrando un contenedor.</p>
        ) : (
          <div className="layer-list">
            {design.nodes.map((_, i) => (
              <NodeRow key={design.nodes[i].id} design={design} index={i} />
            ))}
          </div>
        )}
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
      {design.type === 'raspa-gana' && <RaspaGanaSections design={design} />}
      {design.type === 'estatico' && <EstaticoSections design={design} />}
      {design.type === 'ruleta' && (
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
        <label className="check">
          <input
            type="checkbox"
            checked={design.floatingTag.enabled}
            onChange={(e) => set((d) => (d.floatingTag.enabled = e.target.checked))}
          />
          ¿Quiere tag de RTS flotante?
        </label>
        {design.floatingTag.enabled && (
          <>
            <Url
              label="Imagen del tag flotante (URL)"
              value={design.floatingTag.imageUrl}
              onChange={(v) => set((d) => (d.floatingTag.imageUrl = v))}
            />
            <label className="check">
              <input
                type="checkbox"
                checked={design.floatingTag.removeTopPadding}
                onChange={(e) => set((d) => (d.floatingTag.removeTopPadding = e.target.checked))}
              />
              ¿Quitar el espacio extra (con-padding-top) de la tarjeta?
            </label>
          </>
        )}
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

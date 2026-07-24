// ============================================================================
// Panel de propiedades del "Inapp estático" (estructura anidada). El slot
// seleccionado puede ser:
//   - el id de un CONTENEDOR → ajustes del contenedor (padding / gap / align)
//   - el id de un BLOQUE (hijo de contenedor o footer suelto) → sus campos
//   - 'bg' → imagen de fondo de la tarjeta
// ============================================================================
import { useBuilder } from '../../store/store'
import { Field, Text, Url, Area, BgEditor, RichText } from '../../components/inputs'
import { CATALOG_BY_ID, type FieldSpec } from './catalog'
import { locateBlock, childrenArrayAt, containerLabel, type EstaticoDesign, type Block } from './model'

const PADDING_OPTS = [
  { value: 'contenedor-padding-centrado', label: 'Centrado (padding lados)' },
  { value: 'contenedor-padding-izquierda', label: 'Izquierda' },
  { value: 'contenedor-no-padding', label: 'Sin padding (full-bleed)' },
]
const GAP_OPTS = [
  { value: 'gap-xs', label: 'XS (2vw)' },
  { value: 'gap-sm', label: 'SM (3vw)' },
  { value: 'gap-md', label: 'MD (4vw)' },
  { value: 'gap-lg', label: 'LG (6vw)' },
]
const ALIGN_OPTS = [
  { value: 'items-center', label: 'Centrados' },
  { value: 'items-start', label: 'A la izquierda' },
]

function Select({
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

export function EstaticoProperties({ design }: { design: EstaticoDesign }) {
  const selectedSlot = useBuilder((s) => s.selectedSlot)
  const select = useBuilder((s) => s.select)

  const isBg = selectedSlot === 'bg'
  const tab = isBg ? 'bg' : 'sel'

  // Resolver qué está seleccionado.
  const containerNode = design.nodes.find((n) => n.id === selectedSlot && n.role === 'container')
  const loc = selectedSlot && !containerNode ? locateBlock(design, selectedSlot) : null
  const looseNode = design.nodes.find((n) => n.role === 'loose' && n.block.id === selectedSlot)

  let body: JSX.Element
  if (isBg) {
    body = <BgEditor design={design} />
  } else if (containerNode && containerNode.role === 'container') {
    body = <ContainerEditor containerId={containerNode.id} />
  } else if (loc) {
    const at = childrenArrayAt(design, loc)
    const block = at?.arr[at.index] ?? null
    // Path del bloque (sin `.props` final) a cualquier profundidad:
    // nodes.<i>.children.<j> o, anidado, nodes.<i>.children.<j>.children.<k>.
    const blockPath = `nodes.${loc.nodeIndex}.${loc.path.map((idx) => `children.${idx}`).join('.')}`
    body = block ? <BlockEditor block={block} propsPath={`${blockPath}.props`} /> : <NoSelection />
  } else if (looseNode && looseNode.role === 'loose') {
    const i = design.nodes.indexOf(looseNode)
    body = <BlockEditor block={looseNode.block} propsPath={`nodes.${i}.block.props`} />
  } else {
    body = <NoSelection />
  }

  return (
    <aside className="panel properties">
      <div className="tabbar">
        <button className={`tab${tab === 'sel' ? ' is-active' : ''}`} onClick={() => isBg && select(null)}>
          Propiedades
        </button>
        <button className={`tab${tab === 'bg' ? ' is-active' : ''}`} onClick={() => select('bg')}>
          Fondo
        </button>
      </div>
      <div className="prop-body">{body}</div>
    </aside>
  )
}

function NoSelection() {
  return (
    <p className="prop-hint">
      Selecciona un contenedor o un bloque (en el preview o en la lista de capas) para editar sus propiedades.
      Recuerda: primero arrastra un <strong>contenedor</strong>, y dentro agregas los componentes. El
      <strong> footer</strong> es independiente.
    </p>
  )
}

function BlockEditor({ block, propsPath }: { block: Block; propsPath: string }) {
  const setFieldValue = useBuilder((s) => s.setFieldValue)
  const def = CATALOG_BY_ID[block.kind]
  if (!def) return <p className="prop-hint">Bloque desconocido: {block.kind}</p>

  const path = (key: string) => `${propsPath}.${key}`

  return (
    <>
      <p className="prop-hint">
        <strong>{def.label}</strong>
      </p>
      {def.fields.map((f: FieldSpec) => {
        // Campo condicional: solo se muestra si su `showIf` (evaluado sobre los
        // props actuales) lo permite — p.ej. los modificadores de mol-fila-icono.
        if (f.showIf && !f.showIf(block.props)) return null
        const value = block.props[f.key] ?? ''
        switch (f.kind) {
          case 'text':
            return <Text key={f.key} label={f.label} value={value} onChange={(v) => setFieldValue(path(f.key), v)} />
          case 'url':
          case 'href':
            return <Url key={f.key} label={f.label} value={value} onChange={(v) => setFieldValue(path(f.key), v)} />
          case 'textarea':
            return <Area key={f.key} label={f.label} rows={4} value={value} onChange={(v) => setFieldValue(path(f.key), v)} />
          case 'html':
            return <Area key={f.key} label={f.label} rows={8} mono value={value} onChange={(v) => setFieldValue(path(f.key), v)} />
          case 'richtext':
            return <RichText key={f.key} label={f.label} value={value} onChange={(v) => setFieldValue(path(f.key), v)} />
          case 'select':
            return (
              <Field key={f.key} label={f.label}>
                <Select value={value} options={f.options} onChange={(v) => setFieldValue(path(f.key), v)} />
              </Field>
            )
          default:
            return null
        }
      })}
    </>
  )
}

function ContainerEditor({ containerId }: { containerId: string }) {
  const design = useBuilder((s) => s.design) as EstaticoDesign
  const mutate = useBuilder((s) => s.mutate)
  const node = design.nodes.find((n) => n.id === containerId)
  if (!node || node.role !== 'container') return <NoSelection />

  const set = (fn: (n: { padding: string; gap: string; align: string }) => void) =>
    mutate((d) => {
      const target = (d as EstaticoDesign).nodes.find((n) => n.id === containerId)
      if (target && target.role === 'container') fn(target)
    })

  return (
    <>
      <p className="prop-hint">
        <strong>{containerLabel(node)}</strong> — los componentes que agregues van dentro de este contenedor.
      </p>
      <Field label="Padding / alineación del contenedor">
        <Select value={node.padding} options={PADDING_OPTS} onChange={(v) => set((n) => (n.padding = v))} />
      </Field>
      <Field label="Espacio entre bloques (gap)">
        <Select value={node.gap} options={GAP_OPTS} onChange={(v) => set((n) => (n.gap = v))} />
      </Field>
      <Field label="Alineación de los bloques">
        <Select value={node.align} options={ALIGN_OPTS} onChange={(v) => set((n) => (n.align = v))} />
      </Field>
    </>
  )
}

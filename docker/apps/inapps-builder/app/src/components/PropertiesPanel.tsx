import type { ReactNode } from 'react'
import { useBuilder, type SlotId } from '../store/store'
import { activeFields, findComponent, type RaspaDesign } from '../model'
import { CTA_STYLES, type ComponentDef } from '../template/manifests'

const TABS: { slot: Exclude<SlotId, null>; label: string }[] = [
  { slot: 'header', label: 'Header' },
  { slot: 'deal', label: 'Deal' },
  { slot: 'cta', label: 'CTA' },
  { slot: 'scratch', label: 'Raspable' },
  { slot: 'bg', label: 'Fondo' },
  { slot: 'legal', label: 'Legales' },
]

export function PropertiesPanel() {
  const design = useBuilder((s) => s.design)
  const selectedSlot = useBuilder((s) => s.selectedSlot)
  const select = useBuilder((s) => s.select)
  const slot = selectedSlot ?? 'header'

  return (
    <aside className="panel properties">
      <div className="tabbar">
        {TABS.map((t) => (
          <button
            key={t.slot}
            className={`tab${slot === t.slot ? ' is-active' : ''}`}
            onClick={() => select(t.slot)}
          >
            {t.label}
          </button>
        ))}
      </div>
      <div className="prop-body">
        {slot === 'header' && <ComponentEditor slot="header" />}
        {slot === 'deal' && <ComponentEditor slot="deal" />}
        {slot === 'cta' && <CtaEditor design={design} />}
        {slot === 'scratch' && <ScratchEditor design={design} />}
        {slot === 'bg' && <BgEditor design={design} />}
        {slot === 'legal' && <LegalEditor design={design} />}
      </div>
    </aside>
  )
}

// ---------------------------------------------------------------------------

function ComponentEditor({ slot }: { slot: 'header' | 'deal' }) {
  const design = useBuilder((s) => s.design)
  const setFieldValue = useBuilder((s) => s.setFieldValue)
  const part = design[slot]
  const comp = findComponent(part.componentId) as ComponentDef | undefined
  if (!comp) return <Empty>Componente desconocido.</Empty>
  const values = activeFields(part)

  return (
    <>
      <p className="prop-hint">Editando: <b>{comp.label}</b></p>
      {comp.fields.map((field) => {
        if (field.type === 'titleSplit') {
          return (
            <div key="title">
              <Text
                label={field.before.label}
                value={values[field.before.key] ?? ''}
                onChange={(v) => setFieldValue(`${slot}.${field.before.key}`, v)}
              />
              <Text
                label={field.after.label}
                value={values[field.after.key] ?? ''}
                onChange={(v) => setFieldValue(`${slot}.${field.after.key}`, v)}
              />
            </div>
          )
        }
        const common = {
          label: field.label,
          value: values[field.key] ?? '',
          onChange: (v: string) => setFieldValue(`${slot}.${field.key}`, v),
        }
        if (field.type === 'src') return <Url key={field.key} {...common} />
        if (field.type === 'href') return <Url key={field.key} {...common} />
        if (field.type === 'html') return <Area key={field.key} rows={8} mono {...common} />
        if (field.type === 'textarea') return <Area key={field.key} {...common} />
        return <Text key={field.key} {...common} />
      })}
    </>
  )
}

function CtaEditor({ design }: { design: RaspaDesign }) {
  const setFieldValue = useBuilder((s) => s.setFieldValue)
  return (
    <>
      <Text label="Texto del botón" value={design.cta.text} onChange={(v) => setFieldValue('cta.text', v)} />
      <Url label="Enlace (href)" value={design.cta.href} onChange={(v) => setFieldValue('cta.href', v)} />
      <Field label="Color del botón">
        <select
          className="select"
          value={design.cta.style}
          onChange={(e) => setFieldValue('cta.style', e.target.value)}
        >
          {CTA_STYLES.map((o) => (
            <option key={o.value} value={o.value}>
              {o.label}
            </option>
          ))}
        </select>
      </Field>
    </>
  )
}

function ScratchEditor({ design }: { design: RaspaDesign }) {
  const mutate = useBuilder((s) => s.mutate)
  const s = design.scratch
  return (
    <>
      <Url
        label="Imagen raspable (URL, capa que se rasca)"
        value={s.coverImage}
        onChange={(v) => mutate((d) => (d.scratch.coverImage = v))}
      />
      <Num
        label="Umbral de revelado (% raspado)"
        value={s.revealThreshold}
        onChange={(v) => mutate((d) => (d.scratch.revealThreshold = v))}
      />
      <Num
        label="Auto-revelar tras (segundos)"
        value={s.autoRevealSeconds}
        onChange={(v) => mutate((d) => (d.scratch.autoRevealSeconds = v))}
      />
      <Text
        label="Evento Braze (logCustomEvent)"
        value={s.brazeEvent}
        onChange={(v) => mutate((d) => (d.scratch.brazeEvent = v))}
      />
      <Text
        label="nombre_campaña"
        value={s.brazeCampaign}
        onChange={(v) => mutate((d) => (d.scratch.brazeCampaign = v))}
      />
    </>
  )
}

function BgEditor({ design }: { design: RaspaDesign }) {
  const mutate = useBuilder((s) => s.mutate)
  return (
    <>
      <p className="prop-hint">Fondo de la tarjeta. Si lo dejas vacío, se usa el color del tema.</p>
      <Url
        label="Imagen de fondo (URL)"
        value={design.bgImage}
        onChange={(v) => mutate((d) => (d.bgImage = v))}
      />
    </>
  )
}

function LegalEditor({ design }: { design: RaspaDesign }) {
  const mutate = useBuilder((s) => s.mutate)
  const setFieldValue = useBuilder((s) => s.setFieldValue)
  return (
    <>
      <label className="check">
        <input
          type="checkbox"
          checked={design.legal.visible}
          onChange={(e) => mutate((d) => (d.legal.visible = e.target.checked))}
        />
        Mostrar textos legales
      </label>
      <Area label="Texto legal" rows={6} value={design.legal.text} onChange={(v) => setFieldValue('legal.text', v)} />
    </>
  )
}

// --- Inputs reutilizables ---------------------------------------------------

function Field({ label, children }: { label: string; children: ReactNode }) {
  return (
    <label className="field">
      <span className="field-label">{label}</span>
      {children}
    </label>
  )
}
function Text({ label, value, onChange }: { label: string; value: string; onChange: (v: string) => void }) {
  return (
    <Field label={label}>
      <input className="input" value={value} onChange={(e) => onChange(e.target.value)} />
    </Field>
  )
}
function Url({ label, value, onChange }: { label: string; value: string; onChange: (v: string) => void }) {
  return (
    <Field label={label}>
      <input className="input" type="url" placeholder="https://…" value={value} onChange={(e) => onChange(e.target.value)} />
    </Field>
  )
}
function Area({
  label,
  value,
  onChange,
  rows = 3,
  mono = false,
}: {
  label: string
  value: string
  onChange: (v: string) => void
  rows?: number
  mono?: boolean
}) {
  return (
    <Field label={label}>
      <textarea
        className={`input area${mono ? ' mono' : ''}`}
        rows={rows}
        value={value}
        onChange={(e) => onChange(e.target.value)}
      />
    </Field>
  )
}
function Num({ label, value, onChange }: { label: string; value: number; onChange: (v: number) => void }) {
  return (
    <Field label={label}>
      <input
        className="input"
        type="number"
        value={value}
        onChange={(e) => onChange(Number(e.target.value))}
      />
    </Field>
  )
}
function Empty({ children }: { children: ReactNode }) {
  return <p className="prop-hint">{children}</p>
}

// ============================================================================
// Inputs de formulario reutilizables por el panel de propiedades de
// CUALQUIER tipo de inapp (Raspa y Gana, Ruleta, futuros tipos).
// ============================================================================
import type { ReactNode } from 'react'
import { useBuilder } from '../store/store'

export function Field({ label, children }: { label: string; children: ReactNode }) {
  return (
    <label className="field">
      <span className="field-label">{label}</span>
      {children}
    </label>
  )
}

export function Text({ label, value, onChange }: { label: string; value: string; onChange: (v: string) => void }) {
  return (
    <Field label={label}>
      <input className="input" value={value} onChange={(e) => onChange(e.target.value)} />
    </Field>
  )
}

export function Url({ label, value, onChange }: { label: string; value: string; onChange: (v: string) => void }) {
  return (
    <Field label={label}>
      <input className="input" type="url" placeholder="https://…" value={value} onChange={(e) => onChange(e.target.value)} />
    </Field>
  )
}

export function Area({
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

export function Num({ label, value, onChange }: { label: string; value: number; onChange: (v: number) => void }) {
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

export function Check({ label, checked, onChange }: { label: string; checked: boolean; onChange: (v: boolean) => void }) {
  return (
    <label className="check">
      <input type="checkbox" checked={checked} onChange={(e) => onChange(e.target.checked)} />
      {label}
    </label>
  )
}

export function Empty({ children }: { children: ReactNode }) {
  return <p className="prop-hint">{children}</p>
}

/** Editor de fondo — genérico, cualquier tipo de inapp tiene `bgImage`. */
export function BgEditor({ design }: { design: { bgImage: string } }) {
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

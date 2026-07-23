// ============================================================================
// Inputs de formulario reutilizables por el panel de propiedades de
// CUALQUIER tipo de inapp (Raspa y Gana, Ruleta, futuros tipos).
// ============================================================================
import { useEffect, useRef, type ReactNode } from 'react'
import { useBuilder } from '../store/store'
import { applyInlineClass, clearInlineFormatting, handleRichKeydown, handleRichPaste } from '../utils/richtext'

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

const RICH_FORMATS: { cls: string; label: string }[] = [
  { cls: 'text-destacado', label: 'Destacado' },
  { cls: 'text-tachado', label: 'Tachado' },
  { cls: 'text-resaltado', label: 'Resaltado' },
]

// Mismas clases que el select "Peso" (whole-block) del átomo Texto — aquí se
// aplican a la selección en vez de a todo el bloque. Nombres de clase deben
// coincidir con `WEIGHT` en types/estatico/catalog.ts.
const RICH_WEIGHTS: { cls: string; label: string }[] = [
  { cls: 'regular', label: 'Regular' },
  { cls: 'medium', label: 'Medium' },
  { cls: 'bold', label: 'Bold' },
  { cls: 'heavy', label: 'Heavy' },
]

/** Editor de texto WYSIWYG mínimo: selecciona una palabra o frase y aplica un
 *  estilo con los botones (en vez de un select que pinta TODO el bloque). El
 *  valor es HTML (con los <span> de formato ya insertados) — ver
 *  types/estatico/catalog.ts (campo kind:'richtext') y utils/richtext.ts. */
export function RichText({ label, value, onChange }: { label: string; value: string; onChange: (v: string) => void }) {
  const ref = useRef<HTMLDivElement>(null)
  const focused = useRef(false)

  // Sincroniza el DOM del contenteditable con el valor externo, salvo
  // mientras el usuario está escribiendo ahí mismo (perdería el cursor).
  useEffect(() => {
    const el = ref.current
    if (el && !focused.current && el.innerHTML !== value) el.innerHTML = value
  }, [value])

  const commit = () => {
    if (ref.current) onChange(ref.current.innerHTML)
  }

  const applyFormat = (cls: string) => {
    const el = ref.current
    if (!el) return
    if (applyInlineClass(window, el, cls)) commit()
  }

  const clearFormat = () => {
    const el = ref.current
    if (!el) return
    if (clearInlineFormatting(window, el)) commit()
  }

  return (
    <div className="field">
      <span className="field-label">{label}</span>
      <div className="rt-toolbar">
        {RICH_FORMATS.map((f) => (
          <button
            key={f.cls}
            type="button"
            className="rt-btn"
            title={`Aplica "${f.label}" a la selección`}
            onMouseDown={(e) => e.preventDefault()}
            onClick={() => applyFormat(f.cls)}
          >
            {f.label}
          </button>
        ))}
        <span className="rt-sep" />
        {RICH_WEIGHTS.map((f) => (
          <button
            key={f.cls}
            type="button"
            className="rt-btn"
            title={`Aplica el peso "${f.label}" a la selección`}
            onMouseDown={(e) => e.preventDefault()}
            onClick={() => applyFormat(f.cls)}
          >
            {f.label}
          </button>
        ))}
        <span className="rt-sep" />
        <button
          type="button"
          className="rt-btn rt-btn-clear"
          title="Quita el formato de la selección"
          onMouseDown={(e) => e.preventDefault()}
          onClick={clearFormat}
        >
          Quitar formato
        </button>
      </div>
      <div
        ref={ref}
        className="input rt-editor"
        contentEditable
        suppressContentEditableWarning
        onFocus={() => (focused.current = true)}
        onBlur={() => (focused.current = false)}
        onInput={commit}
        onKeyDown={(e) => handleRichKeydown(e.nativeEvent, document)}
        onPaste={(e) => handleRichPaste(e.nativeEvent, document)}
      />
      <p className="rt-hint">Selecciona una palabra o frase y aplica un estilo o un peso.</p>
    </div>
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

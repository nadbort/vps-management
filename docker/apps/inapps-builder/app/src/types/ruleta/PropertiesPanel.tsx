import { useState } from 'react'
import { useBuilder, type SlotId } from '../../store/store'
import { CTA_STYLES } from '../../template/manifests'
import { Field, Text, Url, Area, Check, BgEditor } from '../../components/inputs'
import { PRIZE_POSITIONS, type RuletaDesign } from './model'

const TABS: { slot: Exclude<SlotId, null>; label: string }[] = [
  { slot: 'header', label: 'Header' },
  { slot: 'wheel', label: 'Rueda' },
  { slot: 'result', label: 'Resultado' },
  { slot: 'bg', label: 'Fondo' },
]

const PRIZE_LABELS: Record<(typeof PRIZE_POSITIONS)[number], string> = {
  top: 'Premio superior', left: 'Premio izquierdo', right: 'Premio derecho', bottom: 'Premio inferior',
}

export function RuletaProperties({ design }: { design: RuletaDesign }) {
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
        {slot === 'header' && <HeaderEditor design={design} />}
        {slot === 'wheel' && <WheelEditor design={design} />}
        {slot === 'result' && <ResultEditor design={design} />}
        {slot === 'bg' && <BgEditor design={design} />}
      </div>
    </aside>
  )
}

function HeaderEditor({ design }: { design: RuletaDesign }) {
  const setFieldValue = useBuilder((s) => s.setFieldValue)
  return (
    <>
      <Url label="Imagen de la píldora (URL)" value={design.header.tagImg} onChange={(v) => setFieldValue('header.tagImg', v)} />
      <Text label="Título" value={design.header.title} onChange={(v) => setFieldValue('header.title', v)} />
    </>
  )
}

function WheelEditor({ design }: { design: RuletaDesign }) {
  const setFieldValue = useBuilder((s) => s.setFieldValue)
  const mutate = useBuilder((s) => s.mutate)
  const w = design.wheel
  const [customIcons, setCustomIcons] = useState(false)

  return (
    <>
      <p className="prop-hint">Los 4 premios están anclados en posiciones fijas de la rueda (igual que el master).</p>
      <Check label="Personalizar iconos de los premios" checked={customIcons} onChange={setCustomIcons} />
      {PRIZE_POSITIONS.map((pos, i) => (
        <div key={pos} className="lib-section">
          <h3>{PRIZE_LABELS[pos]}</h3>
          {customIcons && (
            <Url
              label="Icono (URL)"
              value={w.prizes[i].iconUrl}
              onChange={(v) => setFieldValue(`wheel.prizes.${i}.iconUrl`, v)}
            />
          )}
          <Text
            label="Texto"
            value={w.prizes[i].text}
            onChange={(v) => setFieldValue(`wheel.prizes.${i}.text`, v)}
          />
        </div>
      ))}

      <div className="lib-section">
        <h3>Logo central (opcional)</h3>
        <Check
          label="Mostrar logo en el centro de la rueda"
          checked={w.centerLogo.enabled}
          onChange={(v) => mutate((d) => ((d as RuletaDesign).wheel.centerLogo.enabled = v))}
        />
        {w.centerLogo.enabled && (
          <Url label="Logo (URL)" value={w.centerLogo.url} onChange={(v) => setFieldValue('wheel.centerLogo.url', v)} />
        )}
      </div>

      <div className="lib-section">
        <h3>Botón de girar</h3>
        <Text label="Texto del botón" value={design.spin.cta.text} onChange={(v) => setFieldValue('spin.cta.text', v)} />
        <Field label="Color del botón">
          <select className="select" value={design.spin.cta.style} onChange={(e) => setFieldValue('spin.cta.style', e.target.value)}>
            {CTA_STYLES.map((o) => (
              <option key={o.value} value={o.value}>{o.label}</option>
            ))}
          </select>
        </Field>
      </div>

      <div className="lib-section">
        <h3>Legales (antes de girar)</h3>
        <Check
          label="Mostrar textos legales"
          checked={design.spin.legal.visible}
          onChange={(v) => mutate((d) => ((d as RuletaDesign).spin.legal.visible = v))}
        />
        <Area label="Texto legal" rows={5} value={design.spin.legal.text} onChange={(v) => setFieldValue('spin.legal.text', v)} />
      </div>
    </>
  )
}

function ResultEditor({ design }: { design: RuletaDesign }) {
  const setFieldValue = useBuilder((s) => s.setFieldValue)
  const mutate = useBuilder((s) => s.mutate)
  const r = design.result

  return (
    <>
      <p className="prop-hint">Pantalla que se muestra al terminar de girar.</p>
      <Url label="Imagen de la píldora (URL)" value={r.tagImg} onChange={(v) => setFieldValue('result.tagImg', v)} />
      <Text label="Título" value={r.title} onChange={(v) => setFieldValue('result.title', v)} />
      <Url label="Logo del aliado (URL)" value={r.logoAliado} onChange={(v) => setFieldValue('result.logoAliado', v)} />
      <Url label="Imagen del premio (URL)" value={r.imgPremio} onChange={(v) => setFieldValue('result.imgPremio', v)} />

      <div className="lib-section">
        <h3>Botón</h3>
        <Text label="Texto del botón" value={r.cta.text} onChange={(v) => setFieldValue('result.cta.text', v)} />
        <Url label="Enlace (href)" value={r.cta.href} onChange={(v) => setFieldValue('result.cta.href', v)} />
        <Field label="Color del botón">
          <select className="select" value={r.cta.style} onChange={(e) => setFieldValue('result.cta.style', e.target.value)}>
            {CTA_STYLES.map((o) => (
              <option key={o.value} value={o.value}>{o.label}</option>
            ))}
          </select>
        </Field>
      </div>

      <div className="lib-section">
        <h3>Legales (resultado)</h3>
        <Check
          label="Mostrar textos legales"
          checked={r.legal.visible}
          onChange={(v) => mutate((d) => ((d as RuletaDesign).result.legal.visible = v))}
        />
        <Area label="Texto legal" rows={5} value={r.legal.text} onChange={(v) => setFieldValue('result.legal.text', v)} />
      </div>
    </>
  )
}

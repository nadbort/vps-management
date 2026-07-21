// ============================================================================
// Modelo de datos del tipo de inapp "Raspa y Gana".
// ============================================================================
import { z } from 'zod'
import { baseFields, baseDesignFields } from '../shared'
import { COMPONENTS, type ComponentKind } from '../../template/manifests'

const fieldsBag = z.record(z.string())

export const raspaGanaSchema = z.object({
  ...baseFields,
  type: z.literal('raspa-gana'),
  header: z.object({ componentId: z.string(), fieldsById: z.record(fieldsBag) }),
  deal: z.object({ componentId: z.string(), fieldsById: z.record(fieldsBag) }),
  scratch: z.object({
    coverImage: z.string(),
    revealThreshold: z.number(),
    autoRevealSeconds: z.number(),
    brazeEvent: z.string(),
    brazeCampaign: z.string(),
  }),
  cta: z.object({ text: z.string(), href: z.string(), style: z.string() }),
  legal: z.object({ text: z.string(), visible: z.boolean() }),
})

export type RaspaDesign = z.infer<typeof raspaGanaSchema>

/** Defaults de todos los componentes de un tipo (header|deal), indexados por id. */
export function defaultFieldsFor(kind: ComponentKind): Record<string, Record<string, string>> {
  const out: Record<string, Record<string, string>> = {}
  for (const c of COMPONENTS) if (c.kind === kind) out[c.id] = { ...c.defaults }
  return out
}

export function componentsOfKind(kind: ComponentKind) {
  return COMPONENTS.filter((c) => c.kind === kind)
}

export function findComponent(id: string) {
  return COMPONENTS.find((c) => c.id === id)
}

const DEFAULT_SCRATCH_COVER =
  'https://braze-images.com/appboy/communication/assets/svg_assets/files/69e113283c0782007171468b/original.svg?1776358183'

export function createRaspaGanaDesign(name = 'Nuevo Raspa y Gana'): RaspaDesign {
  const base = baseDesignFields()
  return {
    ...base,
    meta: { ...base.meta, name },
    type: 'raspa-gana',
    header: { componentId: 'header-tag-text', fieldsById: defaultFieldsFor('header') },
    deal: { componentId: 'deal-img', fieldsById: defaultFieldsFor('deal') },
    scratch: {
      coverImage: DEFAULT_SCRATCH_COVER,
      revealThreshold: 70,
      autoRevealSeconds: 3,
      brazeEvent: 'Premio_Revelado',
      brazeCampaign: 'Rasca_Gana_Pizza',
    },
    cta: { text: 'Lo quiero', href: 'https://', style: 'default' },
    legal: { text: 'Aplican términos y condiciones.', visible: true },
  }
}

/** Campos activos del header/deal según el componentId seleccionado. */
export function activeFields(part: { componentId: string; fieldsById: Record<string, Record<string, string>> }) {
  return part.fieldsById[part.componentId] ?? {}
}

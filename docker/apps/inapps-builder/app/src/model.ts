// ============================================================================
// Modelo de datos de un diseño de In-App "Raspa y Gana".
// Un diseño = un objeto JSON serializable, con schemaVersion para migraciones.
// ============================================================================
import { z } from 'zod'
import { COMPONENTS, type ComponentKind } from './template/manifests'

export const SCHEMA_VERSION = 1

const fieldsBag = z.record(z.string())

export const designSchema = z.object({
  schemaVersion: z.literal(SCHEMA_VERSION),
  meta: z.object({
    id: z.string(),
    name: z.string(),
    inappType: z.literal('raspa-gana'),
    createdAt: z.string(),
    updatedAt: z.string(),
  }),
  layout: z.string(),
  theme: z.string(),
  bgImage: z.string(),
  overlay: z.object({ position: z.string(), intensity: z.string() }),
  cintillo: z.boolean(),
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
  closeButton: z.boolean(),
})

export type RaspaDesign = z.infer<typeof designSchema>

// --- Helpers ----------------------------------------------------------------

export function uid(): string {
  if (typeof crypto !== 'undefined' && 'randomUUID' in crypto) return crypto.randomUUID()
  return 'id-' + Math.abs(Date.now() ^ Math.floor(Math.random() * 1e9)).toString(36)
}

/** Defaults de todos los componentes de un tipo, indexados por id. */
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

export function createDesign(name = 'Nuevo Raspa y Gana'): RaspaDesign {
  const now = new Date().toISOString()
  return {
    schemaVersion: SCHEMA_VERSION,
    meta: { id: uid(), name, inappType: 'raspa-gana', createdAt: now, updatedAt: now },
    layout: 'inapp-center',
    theme: 'pro-black',
    bgImage: '',
    overlay: { position: 'none', intensity: 'suave' },
    cintillo: false,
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
    closeButton: true,
  }
}

/** Campos activos del header/deal según el componentId seleccionado. */
export function activeFields(part: { componentId: string; fieldsById: Record<string, Record<string, string>> }) {
  return part.fieldsById[part.componentId] ?? {}
}

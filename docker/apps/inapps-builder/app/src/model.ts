// ============================================================================
// Modelo de datos: un diseño = un JSON serializable con schemaVersion, unión
// discriminada por `type` entre los tipos de inapp registrados. Este archivo
// es el punto de entrada estable — el detalle de cada tipo vive en
// `types/<id>/model.ts` (ver types/registry.ts para el registro completo).
// ============================================================================
import { z } from 'zod'
import { raspaGanaSchema, type RaspaDesign } from './types/raspaGana/model'
import { ruletaSchema, type RuletaDesign } from './types/ruleta/model'

export { SCHEMA_VERSION, uid } from './types/shared'
export type { RaspaDesign } from './types/raspaGana/model'
export type { RuletaDesign } from './types/ruleta/model'
export {
  createRaspaGanaDesign,
  activeFields,
  findComponent,
  componentsOfKind,
  defaultFieldsFor,
} from './types/raspaGana/model'
export { createRuletaDesign } from './types/ruleta/model'

export const designSchema = z.discriminatedUnion('type', [raspaGanaSchema, ruletaSchema])
export type Design = RaspaDesign | RuletaDesign
export type InappType = Design['type']

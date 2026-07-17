// ============================================================================
// Migraciones de esquema. Cada entrada transforma de la versión (índice+1)
// a la siguiente. Al cargar/importar un diseño se aplican en cadena hasta
// SCHEMA_VERSION. Hoy solo existe la v1; futuras versiones añaden funciones.
// ============================================================================
import { SCHEMA_VERSION, designSchema, type RaspaDesign } from '../model'

type Migration = (d: any) => any

const migrations: Record<number, Migration> = {
  // 1: (d) => ({ ...d, schemaVersion: 2, /* nuevo campo */ }),
}

export function migrate(raw: any): RaspaDesign {
  let d = raw
  let v = typeof d?.schemaVersion === 'number' ? d.schemaVersion : 1
  while (v < SCHEMA_VERSION) {
    const step = migrations[v]
    if (!step) throw new Error(`No hay migración desde la versión ${v}`)
    d = step(d)
    v = d.schemaVersion
  }
  return designSchema.parse(d)
}

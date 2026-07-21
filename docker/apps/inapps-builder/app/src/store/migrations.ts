// ============================================================================
// Migraciones de esquema. Cada entrada transforma de la versión (índice+1)
// a la siguiente. Al cargar/importar un diseño se aplican en cadena hasta
// SCHEMA_VERSION. Hoy solo existe la v1; futuras versiones añaden funciones.
// ============================================================================
import { SCHEMA_VERSION, designSchema, type Design } from '../model'

type Migration = (d: any) => any

const migrations: Record<number, Migration> = {
  // v1 → v2: `meta.inappType` (único tipo posible: raspa-gana) pasa a ser el
  // campo raíz `type`, discriminante de la unión de tipos de inapp.
  1: (d) => {
    const { inappType, ...meta } = d.meta ?? {}
    return { ...d, schemaVersion: 2, type: inappType ?? 'raspa-gana', meta }
  },
}

export function migrate(raw: any): Design {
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

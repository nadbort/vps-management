// ============================================================================
// Piezas compartidas entre TODOS los tipos de inapp (envelope común del
// modelo de datos). Sin dependencias hacia arriba (model.ts, los tipos
// concretos) para evitar ciclos de imports.
// ============================================================================
import { z } from 'zod'

export const SCHEMA_VERSION = 5

export function uid(): string {
  if (typeof crypto !== 'undefined' && 'randomUUID' in crypto) return crypto.randomUUID()
  return 'id-' + Math.abs(Date.now() ^ Math.floor(Math.random() * 1e9)).toString(36)
}

/** Campos que comparten todos los tipos de inapp (envolvente del documento). */
export const baseFields = {
  schemaVersion: z.literal(SCHEMA_VERSION),
  meta: z.object({
    id: z.string(),
    name: z.string(),
    createdAt: z.string(),
    updatedAt: z.string(),
  }),
  layout: z.string(),
  theme: z.string(),
  bgImage: z.string(),
  overlay: z.object({ position: z.string(), intensity: z.string() }),
  cintillo: z.boolean(),
  closeButton: z.boolean(),
  // Tag de RTS flotante: caso predefinido (no configurable por URL) del
  // ".tag-flotante-slot" del shell — ver DOCUMENTACION-COMPONENTES-INAPP.md
  // sección 6.5. `removeTopPadding` es un control INDEPENDIENTE del checkbox
  // del tag: por defecto (false) el aire extra (con-padding-top) permanece;
  // si se activa, se quita SOLO el padding sin apagar el tag flotante.
  floatingTag: z.object({ enabled: z.boolean(), removeTopPadding: z.boolean() }),
}

export function baseDesignFields() {
  const now = new Date().toISOString()
  return {
    schemaVersion: SCHEMA_VERSION as typeof SCHEMA_VERSION,
    meta: { id: uid(), name: '', createdAt: now, updatedAt: now },
    layout: 'inapp-center',
    theme: 'pro-black',
    bgImage: '',
    overlay: { position: 'none', intensity: 'suave' },
    cintillo: false,
    closeButton: true,
    floatingTag: { enabled: false, removeTopPadding: false },
  }
}

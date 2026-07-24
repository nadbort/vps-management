// ============================================================================
// Piezas compartidas entre TODOS los tipos de inapp (envelope común del
// modelo de datos). Sin dependencias hacia arriba (model.ts, los tipos
// concretos) para evitar ciclos de imports.
// ============================================================================
import { z } from 'zod'

export const SCHEMA_VERSION = 8

/** Imagen por defecto del tag de RTS flotante — se usa al crear un diseño
 *  nuevo y como valor de referencia en la migración v5→v6 (que agrega el
 *  campo `imageUrl`, antes fijo, a diseños existentes). */
export const RTS_TAG_DEFAULT_IMG_URL =
  'https://braze-images.com/appboy/communication/assets/image_assets/images/6a5fa754d985e50088052cbb/original.png?1784653652'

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
  // Tag de RTS flotante: el ".tag-flotante-slot" del shell — ver
  // DOCUMENTACION-COMPONENTES-INAPP.md sección 6.5. `imageUrl` es
  // configurable igual que un tag normal (trae un default de Braze, pero se
  // puede cambiar). `removeTopPadding` es un control INDEPENDIENTE del
  // checkbox del tag: por defecto (false) el aire extra (con-padding-top)
  // permanece; si se activa, se quita SOLO el padding sin apagar el tag.
  floatingTag: z.object({ enabled: z.boolean(), imageUrl: z.string(), removeTopPadding: z.boolean() }),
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
    floatingTag: { enabled: false, imageUrl: RTS_TAG_DEFAULT_IMG_URL, removeTopPadding: false },
  }
}

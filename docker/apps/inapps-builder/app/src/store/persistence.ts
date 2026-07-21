// ============================================================================
// Persistencia en localStorage (sin servidor). Un índice liviano + un registro
// por diseño, para no reescribir todo en cada autosave.
// ============================================================================
import { designSchema, type Design } from '../model'
import { migrate } from './migrations'

const INDEX_KEY = 'inapps:index'
const designKey = (id: string) => `inapps:design:${id}`

export interface DesignIndexEntry {
  id: string
  name: string
  theme: string
  type: string
  updatedAt: string
}

export function listDesigns(): DesignIndexEntry[] {
  try {
    const raw = localStorage.getItem(INDEX_KEY)
    if (!raw) return []
    const arr = JSON.parse(raw) as DesignIndexEntry[]
    return arr.sort((a, b) => (a.updatedAt < b.updatedAt ? 1 : -1))
  } catch {
    return []
  }
}

function writeIndex(entries: DesignIndexEntry[]) {
  localStorage.setItem(INDEX_KEY, JSON.stringify(entries))
}

function upsertIndex(d: Design) {
  const entries = listDesigns().filter((e) => e.id !== d.meta.id)
  entries.push({ id: d.meta.id, name: d.meta.name, theme: d.theme, type: d.type, updatedAt: d.meta.updatedAt })
  writeIndex(entries)
}

export function loadDesign(id: string): Design | null {
  try {
    const raw = localStorage.getItem(designKey(id))
    if (!raw) return null
    return migrate(JSON.parse(raw))
  } catch (e) {
    console.error('No se pudo cargar el diseño', id, e)
    return null
  }
}

export type SaveResult = { ok: true } | { ok: false; error: string }

export function saveDesign(d: Design): SaveResult {
  try {
    d.meta.updatedAt = new Date().toISOString()
    localStorage.setItem(designKey(d.meta.id), JSON.stringify(d))
    upsertIndex(d)
    return { ok: true }
  } catch (e: any) {
    const quota = e && (e.name === 'QuotaExceededError' || e.code === 22)
    return {
      ok: false,
      error: quota
        ? 'Se agotó el espacio del navegador. Exporta diseños a JSON y elimina los que no uses.'
        : 'No se pudo guardar: ' + (e?.message ?? e),
    }
  }
}

export function deleteDesign(id: string) {
  localStorage.removeItem(designKey(id))
  writeIndex(listDesigns().filter((e) => e.id !== id))
}

export function importDesign(raw: unknown): Design {
  // migrate() valida con zod al final; lanza si el objeto no cumple el esquema.
  return migrate(raw)
}

export function validateDesign(d: Design): boolean {
  return designSchema.safeParse(d).success
}

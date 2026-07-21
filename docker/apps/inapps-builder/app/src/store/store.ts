// ============================================================================
// Store principal (zustand + zundo). Mantiene el diseño activo y el slot
// seleccionado, con undo/redo temporal y autosave a localStorage.
// ============================================================================
import { create } from 'zustand'
import { useStore as useZustandStore } from 'zustand'
import { temporal } from 'zundo'
import { createRaspaGanaDesign, findComponent, type Design } from '../model'
import { saveDesign } from './persistence'

export type SlotId = 'header' | 'deal' | 'cta' | 'legal' | 'bg' | 'scratch' | 'wheel' | 'result' | null

export type EditOrigin = 'panel' | 'iframe'

interface BuilderState {
  design: Design
  selectedSlot: SlotId
  /** De dónde vino el último cambio: 'iframe' evita que el preview se
   *  reconstruya (perdería el cursor mientras se escribe inline). */
  editOrigin: EditOrigin
  saveStatus: 'idle' | 'saving' | 'saved' | 'error'
  saveError: string | null

  select: (slot: SlotId) => void
  mutate: (fn: (d: Design) => void, origin?: EditOrigin) => void
  setFieldValue: (path: string, value: string, origin?: EditOrigin) => void
  setHeaderVariant: (id: string) => void
  setDealType: (id: string) => void
  replaceDesign: (d: Design, resetHistory?: boolean) => void
  newDesign: (d: Design) => void
}

function clone<T>(v: T): T {
  return structuredClone(v)
}

function ensureFields(part: { componentId: string; fieldsById: Record<string, Record<string, string>> }) {
  if (!part.fieldsById[part.componentId]) {
    const comp = findComponent(part.componentId)
    part.fieldsById[part.componentId] = comp ? { ...comp.defaults } : {}
  }
}

/** Escribe `value` en `path` (dot-path, soporta índices de array numéricos)
 *  dentro de un objeto — usado por los tipos que no necesitan la indirección
 *  fieldsById de Raspa y Gana (Ruleta, y futuros tipos). */
function setByPath(obj: any, path: string, value: unknown) {
  const keys = path.split('.')
  let cur = obj
  for (let i = 0; i < keys.length - 1; i++) {
    const k = keys[i]
    cur = cur[/^\d+$/.test(k) ? Number(k) : k]
  }
  const last = keys[keys.length - 1]
  cur[/^\d+$/.test(last) ? Number(last) : last] = value
}

export const useBuilder = create<BuilderState>()(
  temporal(
    (set, get) => ({
      design: createRaspaGanaDesign(),
      selectedSlot: null,
      editOrigin: 'panel',
      saveStatus: 'idle',
      saveError: null,

      select: (slot) => set({ selectedSlot: slot }),

      mutate: (fn, origin = 'panel') => {
        const next = clone(get().design)
        fn(next)
        set({ design: next, editOrigin: origin })
      },

      setFieldValue: (path, value, origin = 'panel') => {
        const slot = path.split('.')[0]
        get().mutate((d) => {
          if ((slot === 'header' || slot === 'deal') && d.type === 'raspa-gana') {
            const part = d[slot]
            ensureFields(part)
            const key = path.slice(slot.length + 1)
            part.fieldsById[part.componentId][key] = value
          } else {
            setByPath(d, path, value)
          }
        }, origin)
      },

      setHeaderVariant: (id) =>
        get().mutate((d) => {
          if (d.type !== 'raspa-gana') return
          d.header.componentId = id
          ensureFields(d.header)
        }),

      setDealType: (id) =>
        get().mutate((d) => {
          if (d.type !== 'raspa-gana') return
          d.deal.componentId = id
          ensureFields(d.deal)
        }),

      replaceDesign: (d, resetHistory = true) => {
        set({ design: clone(d), selectedSlot: null })
        if (resetHistory) useBuilder.temporal.getState().clear()
      },

      newDesign: (d) => {
        set({ design: d, selectedSlot: null })
        useBuilder.temporal.getState().clear()
      },
    }),
    {
      limit: 100,
      // Solo el diseño entra al historial de undo/redo (no la selección de UI).
      partialize: (s) => ({ design: s.design }) as any,
      // Agrupa ráfagas de tipeo en menos entradas de historial.
      handleSet: (handleSet) => {
        let t: ReturnType<typeof setTimeout> | undefined
        return (pastState: any) => {
          clearTimeout(t)
          t = setTimeout(() => handleSet(pastState), 400)
        }
      },
    },
  ),
)

// --- Autosave (debounced) ---------------------------------------------------
let saveTimer: ReturnType<typeof setTimeout> | undefined
useBuilder.subscribe((state, prev) => {
  if (state.design === prev.design) return
  useBuilder.setState({ saveStatus: 'saving' })
  clearTimeout(saveTimer)
  saveTimer = setTimeout(() => {
    const res = saveDesign(useBuilder.getState().design)
    useBuilder.setState(
      res.ok
        ? { saveStatus: 'saved', saveError: null }
        : { saveStatus: 'error', saveError: res.error },
    )
  }, 800)
})

// --- Hook reactivo para el estado de undo/redo ------------------------------
export function useTemporal() {
  const past = useZustandStore(useBuilder.temporal, (s) => s.pastStates.length)
  const future = useZustandStore(useBuilder.temporal, (s) => s.futureStates.length)
  return {
    canUndo: past > 0,
    canRedo: future > 0,
    undo: () => useBuilder.temporal.getState().undo(),
    redo: () => useBuilder.temporal.getState().redo(),
  }
}

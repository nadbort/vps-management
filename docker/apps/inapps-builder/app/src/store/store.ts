// ============================================================================
// Store principal (zustand + zundo). Mantiene el diseño activo y el slot
// seleccionado, con undo/redo temporal y autosave a localStorage.
// ============================================================================
import { create } from 'zustand'
import { useStore as useZustandStore } from 'zustand'
import { temporal } from 'zundo'
import {
  createRaspaGanaDesign,
  createBlock,
  createContainerNode,
  createLooseFooter,
  findComponent,
  locateBlock,
  childrenArrayAt,
  findChildrenArray,
  findBlock,
  activeContainerId,
  isLooseKind,
  isKindAllowedIn,
  uid,
  type Design,
  type Block,
} from '../model'
import { saveDesign } from './persistence'

// Slot seleccionado. Para Raspa y Gana / Ruleta es una etiqueta fija
// ('header', 'deal', 'wheel'…); para el inapp estático es el id de un bloque
// o 'container'. Se modela como string para admitir ambos casos.
export type SlotId = string | null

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
  // --- Inapp estático (estructura anidada nodes[], con bloques-grupo) ---
  addContainer: (padding?: string, atIndex?: number) => void
  addLooseFooter: (atIndex?: number) => void
  /** Añade un componente dentro de un contenedor O de un bloque-grupo (el
   *  activo si no se indica `parentId`). Devuelve false si no hay dónde
   *  ponerlo, o si ese `kind` no está permitido en el grupo destino. */
  addComponent: (kind: string, parentId?: string, atIndex?: number) => boolean
  removeNode: (nodeId: string) => void
  moveNode: (fromIndex: number, toIndex: number) => void
  removeChild: (blockId: string) => void
  /** `parentId`: id del contenedor O del bloque-grupo dueño de esos hijos. */
  moveChild: (parentId: string, fromIndex: number, toIndex: number) => void
  moveChildToContainer: (blockId: string, toParentId: string, atIndex?: number) => void
  duplicateChild: (blockId: string) => void
  replaceDesign: (d: Design, resetHistory?: boolean) => void
  newDesign: (d: Design) => void
}

const clampIdx = (i: number, len: number) => Math.max(0, Math.min(i, len))

/** Ids de un bloque y de TODOS sus descendientes (si es un grupo anidado). */
function allBlockIds(b: Block): string[] {
  return [b.id, ...(b.children ?? []).flatMap(allBlockIds)]
}

/** Copia un bloque con un id NUEVO — y, si es un grupo, ids nuevos también
 *  para todos sus descendientes (si no, un bloque duplicado compartiría id
 *  con el original y romperia la selección/edición de cualquiera de los dos). */
function deepCloneBlock(b: Block): Block {
  return {
    ...b,
    id: uid(),
    props: { ...b.props },
    children: b.children ? b.children.map(deepCloneBlock) : undefined,
  }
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

      addContainer: (padding, atIndex) => {
        const node = createContainerNode(padding)
        get().mutate((d) => {
          if (d.type !== 'estatico') return
          const i = atIndex ?? d.nodes.length
          d.nodes.splice(clampIdx(i, d.nodes.length), 0, node)
        })
        set({ selectedSlot: node.id })
      },

      addLooseFooter: (atIndex) => {
        const node = createLooseFooter()
        get().mutate((d) => {
          if (d.type !== 'estatico') return
          const i = atIndex ?? d.nodes.length
          d.nodes.splice(clampIdx(i, d.nodes.length), 0, node)
        })
        set({ selectedSlot: node.block.id })
      },

      addComponent: (kind, parentId, atIndex) => {
        if (isLooseKind(kind)) {
          get().addLooseFooter()
          return true
        }
        const block = createBlock(kind)
        let ok = false
        get().mutate((d) => {
          if (d.type !== 'estatico') return
          const pid = parentId ?? activeContainerId(d, get().selectedSlot)
          if (!pid) return
          // Si el destino es un bloque-grupo (no un contenedor de nivel
          // superior), respeta su whitelist de kinds permitidos.
          const parentBlock = findBlock(d, pid)
          if (!isKindAllowedIn(kind, parentBlock?.kind ?? null)) return
          const arr = findChildrenArray(d, pid)
          if (!arr) return
          const i = atIndex ?? arr.length
          arr.splice(clampIdx(i, arr.length), 0, block)
          ok = true
        })
        if (ok) set({ selectedSlot: block.id })
        return ok
      },

      removeNode: (nodeId) => {
        let removed: string[] = []
        get().mutate((d) => {
          if (d.type !== 'estatico') return
          const n = d.nodes.find((x) => x.id === nodeId)
          if (n) removed = n.role === 'container' ? [n.id, ...n.children.flatMap(allBlockIds)] : [n.id, n.block.id]
          d.nodes = d.nodes.filter((x) => x.id !== nodeId)
        })
        if (removed.includes(get().selectedSlot ?? '')) set({ selectedSlot: null })
      },

      moveNode: (fromIndex, toIndex) =>
        get().mutate((d) => {
          if (d.type !== 'estatico') return
          if (fromIndex < 0 || fromIndex >= d.nodes.length) return
          const [n] = d.nodes.splice(fromIndex, 1)
          d.nodes.splice(clampIdx(toIndex, d.nodes.length), 0, n)
        }),

      removeChild: (blockId) => {
        let removed: string[] = []
        get().mutate((d) => {
          if (d.type !== 'estatico') return
          const loc = locateBlock(d, blockId)
          if (!loc) return
          const at = childrenArrayAt(d, loc)
          if (!at) return
          removed = allBlockIds(at.arr[at.index])
          at.arr.splice(at.index, 1)
        })
        if (removed.includes(get().selectedSlot ?? '')) set({ selectedSlot: null })
      },

      moveChild: (parentId, fromIndex, toIndex) =>
        get().mutate((d) => {
          if (d.type !== 'estatico') return
          const arr = findChildrenArray(d, parentId)
          if (!arr) return
          if (fromIndex < 0 || fromIndex >= arr.length) return
          const [b] = arr.splice(fromIndex, 1)
          arr.splice(clampIdx(toIndex, arr.length), 0, b)
        }),

      moveChildToContainer: (blockId, toParentId, atIndex) =>
        get().mutate((d) => {
          if (d.type !== 'estatico') return
          const loc = locateBlock(d, blockId)
          if (!loc) return
          const source = childrenArrayAt(d, loc)
          if (!source) return
          const block = source.arr[source.index]
          // Un grupo destino solo admite los kinds de su whitelist.
          const targetParentBlock = findBlock(d, toParentId)
          if (!isKindAllowedIn(block.kind, targetParentBlock?.kind ?? null)) return
          const targetArr = findChildrenArray(d, toParentId)
          if (!targetArr) return
          source.arr.splice(source.index, 1)
          const i = atIndex ?? targetArr.length
          targetArr.splice(clampIdx(i, targetArr.length), 0, block)
        }),

      duplicateChild: (blockId) => {
        let newId: string | null = null
        get().mutate((d) => {
          if (d.type !== 'estatico') return
          const loc = locateBlock(d, blockId)
          if (!loc) return
          const at = childrenArrayAt(d, loc)
          if (!at) return
          const copy = deepCloneBlock(at.arr[at.index])
          newId = copy.id
          at.arr.splice(at.index + 1, 0, copy)
        })
        if (newId) set({ selectedSlot: newId })
      },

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

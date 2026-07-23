// ============================================================================
// Modelo de datos del tipo de inapp "Inapp estático" (canvas libre ANIDADO).
// ----------------------------------------------------------------------------
// Estructura: el canvas es una lista ORDENADA de NODOS de nivel superior. Un
// nodo es:
//   - un CONTENEDOR (`contenedor-padding-*` con gap/align propios) que aloja
//     una lista de bloques hijos (átomos/moléculas/organismos, MENOS footer), o
//   - un bloque SUELTO independiente de los contenedores (hoy solo el footer).
//
// Los componentes NO se sueltan directo en la tarjeta: primero se arrastra un
// contenedor y dentro de él se agregan. El footer sí es independiente.
//
// Un BLOQUE puede a su vez tener sus propios `children` (p.ej. la molécula
// "Grupo de texto" — ver catalog.ts, `isGroup`/`allowedChildKinds`), lo que da
// un tercer nivel de anidamiento: contenedor → grupo → átomos. `Block` es por
// eso un tipo RECURSIVO (`children` opcional); las funciones de localización
// (`locateBlock`/`childrenArrayAt`/`findChildrenArray`) están escritas para
// cualquier profundidad, no solo "hijo directo de un contenedor".
// ============================================================================
import { z } from 'zod'
import { baseFields, baseDesignFields, uid } from '../shared'
import { CATALOG_BY_ID } from './catalog'

export interface Block {
  id: string
  kind: string
  props: Record<string, string>
  /** Solo presente en bloques "grupo" (ver `BlockDef.isGroup`). */
  children?: Block[]
}

export const blockSchema: z.ZodType<Block> = z.lazy(() =>
  z.object({
    id: z.string(),
    kind: z.string(),
    props: z.record(z.string()),
    children: z.array(blockSchema).optional(),
  }),
)

export const containerNodeSchema = z.object({
  id: z.string(),
  role: z.literal('container'),
  padding: z.string(),
  gap: z.string(),
  align: z.string(),
  children: z.array(blockSchema),
})
export type ContainerNode = z.infer<typeof containerNodeSchema>

export const looseNodeSchema = z.object({
  id: z.string(),
  role: z.literal('loose'),
  block: blockSchema,
})
export type LooseNode = z.infer<typeof looseNodeSchema>

export const nodeSchema = z.discriminatedUnion('role', [containerNodeSchema, looseNodeSchema])
export type EstaticoNode = z.infer<typeof nodeSchema>

export const estaticoSchema = z.object({
  ...baseFields,
  type: z.literal('estatico'),
  nodes: z.array(nodeSchema),
})
export type EstaticoDesign = z.infer<typeof estaticoSchema>

/** Bloques que NO pueden vivir dentro de un contenedor (son de nivel superior). */
export const LOOSE_KINDS = ['footer']
export function isLooseKind(kind: string): boolean {
  return LOOSE_KINDS.includes(kind)
}

/** ¿Este kind puede agregarse dentro del bloque `parentKind`? Los contenedores
 *  (parentKind == null) aceptan cualquier cosa menos footer; un bloque grupo
 *  (p.ej. text-group) solo lo que liste en `allowedChildKinds`. */
export function isKindAllowedIn(kind: string, parentKind: string | null): boolean {
  if (isLooseKind(kind)) return false
  if (!parentKind) return true
  const parentDef = CATALOG_BY_ID[parentKind]
  if (!parentDef?.isGroup) return true
  return !parentDef.allowedChildKinds || parentDef.allowedChildKinds.includes(kind)
}

// --- Constructores ----------------------------------------------------------

export function createBlock(kind: string): Block {
  const def = CATALOG_BY_ID[kind]
  const block: Block = { id: uid(), kind, props: def ? { ...def.defaults } : {} }
  if (def?.isGroup) block.children = []
  return block
}

export function createContainerNode(padding = 'contenedor-padding-centrado'): ContainerNode {
  return { id: uid(), role: 'container', padding, gap: 'gap-lg', align: 'items-center', children: [] }
}

export function createLooseFooter(): LooseNode {
  return { id: uid(), role: 'loose', block: createBlock('footer') }
}

export function createEstaticoDesign(name = 'Nuevo inapp estático'): EstaticoDesign {
  const base = baseDesignFields()
  const container = createContainerNode('contenedor-padding-centrado')
  container.children = [createBlock('header-texto')]
  return {
    ...base,
    meta: { ...base.meta, name },
    type: 'estatico',
    theme: 'neon',
    nodes: [container, createLooseFooter()],
  }
}

// --- Type guards + localización ---------------------------------------------

export function isContainer(node: EstaticoNode): node is ContainerNode {
  return node.role === 'container'
}

/** Devuelve el nodo por id + su índice de nivel superior. */
export function findNode(d: EstaticoDesign, id: string): { node: EstaticoNode; index: number } | null {
  const index = d.nodes.findIndex((n) => n.id === id)
  return index >= 0 ? { node: d.nodes[index], index } : null
}

/** Ubicación de un bloque dentro de un contenedor: el índice del nodo de nivel
 *  superior que lo contiene, y la secuencia de índices para llegar a él
 *  bajando por `children` (longitud 1 = hijo directo del contenedor,
 *  longitud 2 = hijo de un grupo anidado dentro del contenedor, etc.). */
export interface BlockLocation {
  nodeIndex: number
  path: number[]
}

function locatePath(blocks: Block[], blockId: string, prefix: number[]): number[] | null {
  for (let i = 0; i < blocks.length; i++) {
    if (blocks[i].id === blockId) return [...prefix, i]
    if (blocks[i].children) {
      const found = locatePath(blocks[i].children!, blockId, [...prefix, i])
      if (found) return found
    }
  }
  return null
}

/** Localiza un bloque (a cualquier profundidad dentro de un contenedor, sea
 *  hijo directo o hijo de un grupo anidado) por su id. */
export function locateBlock(d: EstaticoDesign, blockId: string): BlockLocation | null {
  for (let i = 0; i < d.nodes.length; i++) {
    const n = d.nodes[i]
    if (n.role !== 'container') continue
    const path = locatePath(n.children, blockId, [])
    if (path) return { nodeIndex: i, path }
  }
  return null
}

/** Array de `children` (referencia real, mutable) donde vive el bloque en esa
 *  ubicación, y su índice dentro de ese array. */
export function childrenArrayAt(d: EstaticoDesign, loc: BlockLocation): { arr: Block[]; index: number } | null {
  const node = d.nodes[loc.nodeIndex]
  if (!node || node.role !== 'container') return null
  let arr: Block[] = node.children
  for (let i = 0; i < loc.path.length - 1; i++) {
    const b = arr[loc.path[i]]
    if (!b?.children) return null
    arr = b.children
  }
  const index = loc.path[loc.path.length - 1]
  return { arr, index }
}

/** El array de `children` (referencia real, mutable) de un contenedor o de un
 *  bloque-grupo por su id — funciona igual para ambos casos, ya que un
 *  contenedor y un grupo son, a estos efectos, "algo que tiene hijos". */
export function findChildrenArray(d: EstaticoDesign, parentId: string): Block[] | null {
  for (let i = 0; i < d.nodes.length; i++) {
    const n = d.nodes[i]
    if (n.role !== 'container') continue
    if (n.id === parentId) return n.children
    const path = locatePath(n.children, parentId, [])
    if (path) {
      const at = childrenArrayAt(d, { nodeIndex: i, path })
      const block = at?.arr[at.index]
      if (block?.children) return block.children
    }
  }
  return null
}

/** El id del padre INMEDIATO de un bloque (el contenedor de nivel superior si
 *  es hijo directo, o el bloque-grupo que lo contiene si está anidado). */
export function parentIdOf(d: EstaticoDesign, loc: BlockLocation): string | null {
  const node = d.nodes[loc.nodeIndex]
  if (!node || node.role !== 'container') return null
  if (loc.path.length === 1) return node.id
  let arr: Block[] = node.children
  for (let i = 0; i < loc.path.length - 2; i++) arr = arr[loc.path[i]].children!
  return arr[loc.path[loc.path.length - 2]].id
}

/** Cualquier bloque por id: a cualquier profundidad dentro de un contenedor,
 *  o el bloque suelto (footer). */
export function findBlock(d: EstaticoDesign, blockId: string): Block | null {
  const loc = locateBlock(d, blockId)
  if (loc) {
    const at = childrenArrayAt(d, loc)
    if (at) return at.arr[at.index]
  }
  for (const n of d.nodes) {
    if (n.role === 'loose' && n.block.id === blockId) return n.block
  }
  return null
}

/** Contenedor/grupo "activo" donde caen los componentes al hacer clic: el
 *  propio bloque seleccionado si admite hijos (contenedor o grupo), el padre
 *  inmediato del bloque seleccionado si no, o el último contenedor. */
export function activeContainerId(d: EstaticoDesign, selectedSlot: string | null): string | null {
  if (selectedSlot) {
    const topNode = d.nodes.find((x) => x.id === selectedSlot)
    if (topNode && topNode.role === 'container') return topNode.id
    const loc = locateBlock(d, selectedSlot)
    if (loc) {
      const at = childrenArrayAt(d, loc)
      const block = at?.arr[at.index]
      if (block && CATALOG_BY_ID[block.kind]?.isGroup) return block.id
      return parentIdOf(d, loc)
    }
  }
  for (let i = d.nodes.length - 1; i >= 0; i--) {
    if (d.nodes[i].role === 'container') return d.nodes[i].id
  }
  return null
}

/** Etiqueta legible del contenedor según su padding. */
export function containerLabel(node: ContainerNode): string {
  if (node.padding === 'contenedor-padding-izquierda') return 'Contenedor · izquierda'
  if (node.padding === 'contenedor-no-padding') return 'Contenedor · full-bleed'
  return 'Contenedor · centrado'
}

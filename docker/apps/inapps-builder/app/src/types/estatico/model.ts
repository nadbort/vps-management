// ============================================================================
// Modelo de datos del tipo de inapp "Inapp estático" (canvas libre ANIDADO).
// ----------------------------------------------------------------------------
// Estructura (iteración 2): el canvas es una lista ORDENADA de NODOS de nivel
// superior. Un nodo es:
//   - un CONTENEDOR (`contenedor-padding-*` con gap/align propios) que aloja
//     una lista de bloques hijos (átomos/moléculas/organismos, MENOS footer), o
//   - un bloque SUELTO independiente de los contenedores (hoy solo el footer).
//
// Los componentes NO se sueltan directo en la tarjeta: primero se arrastra un
// contenedor y dentro de él se agregan. El footer sí es independiente.
// ============================================================================
import { z } from 'zod'
import { baseFields, baseDesignFields, uid } from '../shared'
import { CATALOG_BY_ID } from './catalog'

export const blockSchema = z.object({
  id: z.string(),
  kind: z.string(),
  props: z.record(z.string()),
})
export type Block = z.infer<typeof blockSchema>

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

// --- Constructores ----------------------------------------------------------

export function createBlock(kind: string): Block {
  const def = CATALOG_BY_ID[kind]
  return { id: uid(), kind, props: def ? { ...def.defaults } : {} }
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

/** Localiza un bloque HIJO (dentro de un contenedor) por su id. */
export function findChild(
  d: EstaticoDesign,
  blockId: string,
): { containerIndex: number; childIndex: number } | null {
  for (let i = 0; i < d.nodes.length; i++) {
    const n = d.nodes[i]
    if (n.role !== 'container') continue
    const j = n.children.findIndex((b) => b.id === blockId)
    if (j >= 0) return { containerIndex: i, childIndex: j }
  }
  return null
}

/** Cualquier bloque por id: hijo de contenedor o bloque suelto (footer). */
export function findBlock(d: EstaticoDesign, blockId: string): Block | null {
  for (const n of d.nodes) {
    if (n.role === 'container') {
      const b = n.children.find((c) => c.id === blockId)
      if (b) return b
    } else if (n.block.id === blockId) {
      return n.block
    }
  }
  return null
}

/** Contenedor "activo" donde caen los componentes al hacer clic: el
 *  seleccionado, el que contiene al bloque seleccionado, o el último. */
export function activeContainerId(d: EstaticoDesign, selectedSlot: string | null): string | null {
  if (selectedSlot) {
    const n = d.nodes.find((x) => x.id === selectedSlot)
    if (n && n.role === 'container') return n.id
    const child = findChild(d, selectedSlot)
    if (child) return d.nodes[child.containerIndex].id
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

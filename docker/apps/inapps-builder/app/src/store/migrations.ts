// ============================================================================
// Migraciones de esquema. Cada entrada transforma de la versión (índice+1)
// a la siguiente. Al cargar/importar un diseño se aplican en cadena hasta
// SCHEMA_VERSION. Hoy solo existe la v1; futuras versiones añaden funciones.
// ============================================================================
import { SCHEMA_VERSION, designSchema, uid, RTS_TAG_DEFAULT_IMG_URL, type Design } from '../model'

type Migration = (d: any) => any

const migrations: Record<number, Migration> = {
  // v1 → v2: `meta.inappType` (único tipo posible: raspa-gana) pasa a ser el
  // campo raíz `type`, discriminante de la unión de tipos de inapp.
  1: (d) => {
    const { inappType, ...meta } = d.meta ?? {}
    return { ...d, schemaVersion: 2, type: inappType ?? 'raspa-gana', meta }
  },
  // v2 → v3: el inapp estático pasa de lista plana {container, blocks[]} a
  // estructura anidada {nodes[]}: los bloques que no son footer se agrupan en
  // un contenedor (con el padding/gap/align que tenía el diseño), y cada footer
  // se convierte en un nodo suelto. Los demás tipos solo suben de versión.
  2: (d) => {
    const out: any = { ...d, schemaVersion: 3 }
    if (d.type === 'estatico') {
      const c = d.container ?? { padding: 'contenedor-padding-centrado', gap: 'gap-lg', align: 'items-center' }
      const nodes: any[] = []
      let pending: any[] = []
      const flush = () => {
        if (pending.length) {
          nodes.push({ id: uid(), role: 'container', padding: c.padding, gap: c.gap, align: c.align, children: pending })
          pending = []
        }
      }
      for (const b of d.blocks ?? []) {
        if (b.kind === 'footer') {
          flush()
          nodes.push({ id: uid(), role: 'loose', block: b })
        } else {
          pending.push(b)
        }
      }
      flush()
      if (nodes.length === 0) {
        nodes.push({ id: uid(), role: 'container', padding: c.padding, gap: c.gap, align: c.align, children: [] })
      }
      out.nodes = nodes
      delete out.blocks
      delete out.container
    }
    return out
  },
  // v3 → v4: el átomo "texto" del inapp estático deja el campo suelto `color`
  // (un select que pintaba TODO el bloque) — ahora destacado/tachado se
  // aplican a fragmentos de texto anidando un <span> dentro de `props.text`
  // (edición WYSIWYG por selección, ver utils/richtext.ts). Se preserva el
  // valor previo envolviendo el texto plano existente en ese <span>.
  3: (d) => {
    const out: any = { ...d, schemaVersion: 4 }
    if (d.type === 'estatico') {
      const escape = (s: string) =>
        String(s ?? '').replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;')
      const migrateBlock = (b: any) => {
        if (b?.kind === 'texto' && b.props?.color) {
          const cls = b.props.color
          const text = b.props.text ?? ''
          b.props = { ...b.props, text: cls ? `<span class="${cls}">${escape(text)}</span>` : text }
          delete b.props.color
        }
      }
      for (const n of out.nodes ?? []) {
        if (n.role === 'container') n.children?.forEach(migrateBlock)
        else if (n.role === 'loose') migrateBlock(n.block)
      }
    }
    return out
  },
  // v4 → v5: nuevo campo de envolvente `floatingTag` (checkbox "Tag de RTS
  // flotante" + control independiente para quitar su `con-padding-top`) —
  // aplica a los 3 tipos por igual, ver shared.ts. Los diseños existentes no
  // lo tenían: se agrega apagado (comportamiento idéntico al de antes).
  4: (d) => ({
    ...d,
    schemaVersion: 5,
    floatingTag: d.floatingTag ?? { enabled: false, removeTopPadding: false },
  }),
  // v5 → v6: `floatingTag` gana `imageUrl` — antes era una imagen fija, ahora
  // se puede cambiar igual que un tag normal. Se agrega con el mismo valor
  // fijo que tenían todos los diseños hasta ahora (comportamiento idéntico).
  5: (d) => ({
    ...d,
    schemaVersion: 6,
    floatingTag: { ...d.floatingTag, imageUrl: d.floatingTag?.imageUrl ?? RTS_TAG_DEFAULT_IMG_URL },
  }),
  // v6 → v7: la molécula "ícono + texto" en fila deja de tener dos clases
  // separadas (`mol-fila-icono-izquierda` / `-centrada`) y pasa a una única
  // `mol-fila-icono` cuya alineación hereda del contenedor padre. Además gana
  // modificadores (icono-arriba, invertir-orden, inner-container + subtono).
  // Se recorre el árbol anidado del estático (contenedores → grupos → átomos).
  6: (d) => {
    const out: any = { ...d, schemaVersion: 7 }
    if (d.type === 'estatico') {
      const migrateBlock = (b: any) => {
        if (b?.kind === 'icono-texto') {
          const p = b.props ?? {}
          if (p.layout === 'mol-fila-icono-izquierda' || p.layout === 'mol-fila-icono-centrada') {
            p.layout = 'mol-fila-icono'
          }
          // Modificadores nuevos, apagados (comportamiento equivalente al previo).
          p.iconoArriba ??= ''
          p.invertir ??= ''
          p.inner ??= ''
          p.innerColor ??= ''
          b.props = p
        }
        b?.children?.forEach(migrateBlock)
      }
      for (const n of out.nodes ?? []) {
        if (n.role === 'container') n.children?.forEach(migrateBlock)
        else if (n.role === 'loose') migrateBlock(n.block)
      }
    }
    return out
  },
  // v7 → v8: la molécula "ícono + texto" gana radio por esquina del
  // inner-container (radiusTL/TR/BR/BL). Se agrega el default '3vw' a los
  // bloques existentes — coincide con el border-radius uniforme de la clase,
  // así que no cambia el aspecto de ningún diseño previo.
  7: (d) => {
    const out: any = { ...d, schemaVersion: 8 }
    if (d.type === 'estatico') {
      const migrateBlock = (b: any) => {
        if (b?.kind === 'icono-texto') {
          const p = b.props ?? {}
          p.radiusTL ??= '3vw'
          p.radiusTR ??= '3vw'
          p.radiusBR ??= '3vw'
          p.radiusBL ??= '3vw'
          b.props = p
        }
        b?.children?.forEach(migrateBlock)
      }
      for (const n of out.nodes ?? []) {
        if (n.role === 'container') n.children?.forEach(migrateBlock)
        else if (n.role === 'loose') migrateBlock(n.block)
      }
    }
    return out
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

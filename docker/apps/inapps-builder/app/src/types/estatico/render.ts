// ============================================================================
// Motor de render del "Inapp estático" (canvas libre ANIDADO). Recorre los
// nodos de nivel superior: cada CONTENEDOR emite su `<div contenedor-*>` con
// los bloques hijos dentro; cada nodo SUELTO (footer) se emite directo, sin
// contenedor. Un bloque puede a su vez ser un GRUPO (`isGroup` en catalog.ts,
// p.ej. "Grupo de texto") con sus propios `children` — `renderBlock` recorre
// eso recursivamente. Como el contenido ya trae sus propios contenedores,
// este tipo usa `rawContent` en el registro para que buildDocument NO añada
// el wrapper `contenedor-padding-centrado` por defecto.
// ============================================================================
import { CATALOG_BY_ID, type RenderCtx } from './catalog'
import type { Block, EstaticoDesign } from './model'
import { proxied, type BuildMode } from '../../template/domUtils'

const EMPTY_GROUP_HINT =
  '<span class="text-body2 regular align-center" style="opacity:.4">Arrastra átomos aquí…</span>'

/** Contexto de render de un bloque: sabe su id (data-slot) y el dot-path de
 *  sus props (data-field), para la edición inline en preview. `blockPath` es
 *  el path del bloque SIN el `.props` final (p.ej. `nodes.0.children.1` o,
 *  anidado, `nodes.0.children.1.children.0`) — `ctxFor` le agrega `.props`. */
function ctxFor(block: Block, blockPath: string, mode: BuildMode): RenderCtx {
  const preview = mode === 'preview'
  const propsPath = `${blockPath}.props`
  return {
    mode,
    root: preview ? ` data-slot="${block.id}"` : '',
    edit: (key, opts) => {
      if (!preview) return ''
      const mode2 = opts?.rich ? 'true' : 'plaintext-only'
      return ` data-field="${propsPath}.${key}" contenteditable="${mode2}"`
    },
    href: (value) => (preview ? '#' : value),
    img: (url) => proxied(url, mode),
  }
}

function renderBlock(block: Block, blockPath: string, mode: BuildMode): string {
  const def = CATALOG_BY_ID[block.kind]
  if (!def) return `<!-- bloque desconocido: ${block.kind} -->`
  const ctx = ctxFor(block, blockPath, mode)

  if (def.isGroup) {
    const children = block.children ?? []
    const childrenHtml = children.length
      ? children.map((c, j) => renderBlock(c, `${blockPath}.children.${j}`, mode)).join('\n        ')
      : mode === 'preview'
        ? EMPTY_GROUP_HINT
        : ''
    return def.render(block.props, ctx, childrenHtml)
  }

  return def.render(block.props, ctx)
}

export function buildInner(d: EstaticoDesign, mode: BuildMode): string {
  const preview = mode === 'preview'
  if (!d.nodes.length) {
    return preview
      ? '<div class="contenedor-padding-centrado gap-lg"><span class="text-body2 regular align-center" style="opacity:.5">Arrastra un contenedor aquí…</span></div>'
      : ''
  }

  return d.nodes
    .map((node, i) => {
      if (node.role === 'container') {
        const slot = preview ? ` data-slot="${node.id}"` : ''
        const cls = [node.padding, node.gap, node.align].filter(Boolean).join(' ')
        const inner = node.children.length
          ? node.children.map((c, j) => renderBlock(c, `nodes.${i}.children.${j}`, mode)).join('\n        ')
          : preview
            ? '<span class="text-body2 regular align-center" style="opacity:.45">Arrastra componentes aquí…</span>'
            : ''
        return `<div class="${cls}"${slot}>\n        ${inner}\n      </div>`
      }
      // Nodo suelto (footer): se emite directo, fuera de cualquier contenedor.
      return renderBlock(node.block, `nodes.${i}.block`, mode)
    })
    .join('\n      ')
}

export function bodyScript(): string {
  return ''
}

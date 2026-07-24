// ============================================================================
// CATÁLOGO DE BLOQUES DEL "INAPP ESTÁTICO" (canvas libre).
// ----------------------------------------------------------------------------
// A diferencia de Raspa y Gana / Ruleta (plantillas fijas), este tipo permite
// componer una pila vertical arbitraria de bloques (átomos / moléculas /
// organismos) que el usuario arrastra desde la librería, reordena en la lista
// de capas y edita inline. Cada bloque se describe aquí con:
//   - sus campos editables (`fields`) + valores por defecto (`defaults`)
//   - una función `render(props, ctx)` que produce el HTML combinando clases.
//
// Las VARIACIONES POR CLASE (tamaño / peso / alineación / color, familias de
// imagen, etc.) se modelan como campos `select` cuyo `value` ES la clase CSS —
// el render las concatena. Esto es lo que el motor por-selector de los otros
// tipos no puede hacer (inyecta valores, no alterna clases), por eso el
// estático usa plantillas inline en vez de fragmentos del master.
//
// Fuente de las clases/estructuras: DOCUMENTACION-COMPONENTES-INAPP.md +
// moleculas/organismos reales del INAPP-MASTER. Todas las clases usadas están
// en el CSS del master (validado por sync-master vía las clases núcleo).
// ============================================================================
import { escHtml, escAttr, type BuildMode } from '../../template/domUtils'

export type BlockCategory = 'atomo' | 'molecula' | 'organismo'

export interface SelectOption {
  value: string
  label: string
}

// `showIf`: si está presente, el campo solo se muestra en el panel de
// propiedades cuando el predicado (evaluado sobre los props actuales del
// bloque) devuelve true. Sirve para modificadores que dependen de otro campo
// (p.ej. los de `mol-fila-icono`, que no aplican al layout en columna).
export type FieldSpec =
  | { key: string; label: string; kind: 'text' | 'textarea' | 'url' | 'href' | 'html'; showIf?: (p: Props) => boolean }
  | { key: string; label: string; kind: 'select'; options: SelectOption[]; showIf?: (p: Props) => boolean }
  // 'richtext': como 'text', pero el valor es HTML (puede traer <span
  // class="text-destacado|text-tachado"> anidados aplicados por selección
  // desde un editor WYSIWYG — ver components/inputs.tsx#RichText). El bloque
  // que lo use NO debe escapar el valor al renderizarlo (ver 'texto' abajo).
  | { key: string; label: string; kind: 'richtext'; showIf?: (p: Props) => boolean }

export type Props = Record<string, string>

/** Contexto de render construido por render.ts para cada bloque (sabe el modo
 *  y el índice del bloque, para estampar los atributos de preview). */
export interface RenderCtx {
  mode: BuildMode
  /** Atributo `data-slot` del elemento raíz del bloque (solo en preview). */
  root: string
  /** Atributos para un nodo de TEXTO editable inline (contenteditable).
   *  `rich: true` habilita contenteditable="true" (permite los <span> de
   *  formato inyectados por selección) en vez de "plaintext-only" (que el
   *  navegador aplanaría a texto plano en el primer tecleo). */
  edit: (key: string, opts?: { rich?: boolean }) => string
  /** href real en export, '#' en preview (para no navegar dentro del iframe). */
  href: (value: string) => string
  /** URL de imagen proxiada en preview (CORS same-origin). */
  img: (url: string) => string
}

export interface BlockDef {
  id: string
  label: string
  category: BlockCategory
  fields: FieldSpec[]
  defaults: Props
  /** Marca este bloque como "grupo": aloja sus propios `children` (otros
   *  bloques del catálogo) en vez de (o además de) props simples — ver
   *  `text-group` abajo. El motor de render (render.ts) recorre `children`
   *  recursivamente y pasa el HTML ya armado como tercer argumento. */
  isGroup?: boolean
  /** Si `isGroup`, qué `kind`s se pueden soltar dentro (whitelist). Sin esta
   *  lista, un grupo aceptaría cualquier cosa — como un contenedor. */
  allowedChildKinds?: string[]
  render: (p: Props, ctx: RenderCtx, childrenHtml?: string) => string
}

// --- Opciones reutilizables (los `value` son clases CSS del master) ---------

const SIZE_TEXT: SelectOption[] = [
  { value: 'text-h1', label: 'H1 · Display gigante' },
  { value: 'text-h2', label: 'H2 · Título principal' },
  { value: 'text-h3', label: 'H3 · Subtítulo' },
  { value: 'text-h4', label: 'H4 · Título pequeño' },
  { value: 'text-body1', label: 'Cuerpo 1' },
  { value: 'text-body2', label: 'Cuerpo 2' },
  { value: 'text-legal', label: 'Legal (mínimo)' },
]

const WEIGHT: SelectOption[] = [
  { value: 'regular', label: 'Regular' },
  { value: 'medium', label: 'Medium' },
  { value: 'bold', label: 'Bold' },
  { value: 'heavy', label: 'Heavy (máximo impacto)' },
]

const ALIGN: SelectOption[] = [
  { value: 'align-left', label: 'Izquierda' },
  { value: 'align-center', label: 'Centro' },
  { value: 'align-right', label: 'Derecha' },
  { value: 'align-justify', label: 'Justificado' },
]

const IMG_ALIGN: SelectOption[] = [
  { value: 'align-left', label: 'Izquierda' },
  { value: 'align-center', label: 'Centro' },
  { value: 'align-right', label: 'Derecha' },
]

const IMG_FAMILY: SelectOption[] = [
  { value: 'img-auto-xs', label: 'Auto · XS (30vw, conserva proporción)' },
  { value: 'img-auto-sm', label: 'Auto · SM (40vw)' },
  { value: 'img-auto-md', label: 'Auto · MD (65vw)' },
  { value: 'img-auto-full', label: 'Auto · Full (100%)' },
  { value: 'img-estatica-xs', label: 'Estática · XS (40vw, recorta 1:1)' },
  { value: 'img-estatica-sm', label: 'Estática · SM (60vw, recorta 1:1)' },
  { value: 'img-estatica-md', label: 'Estática · MD (65vw, 72:55)' },
  { value: 'img-estatica-full', label: 'Estática · Full (banner 2:1)' },
]

const DEAL_FRAME: SelectOption[] = [
  { value: 'img-estatica-xs', label: 'XS (40vw)' },
  { value: 'img-estatica-sm', label: 'SM (60vw)' },
  { value: 'img-estatica-md', label: 'MD (65vw)' },
  { value: 'img-estatica-full', label: 'Full (100%)' },
]

const ICON_SIZE: SelectOption[] = [
  { value: 'icon-sm', label: 'SM (4vw)' },
  { value: 'icon-md', label: 'MD (8vw)' },
  { value: 'icon-lg', label: 'LG (12vw)' },
  { value: 'icon-xl', label: 'XL (18vw)' },
]

const ICON_TINT: SelectOption[] = [
  { value: '', label: 'Colores originales' },
  { value: 'icono-color-tema', label: 'Teñido con el color del tema' },
]

const LOGO_VARIANT: SelectOption[] = [
  { value: 'logo-cuadrado', label: 'Cuadrado (20vw)' },
  { value: 'logo-panoramico', label: 'Panorámico (50×9vw)' },
]

const TAG_VARIANT: SelectOption[] = [
  { value: 'pildora-tag-img', label: 'Píldora / Tag' },
  { value: 'sellos-img', label: 'Sello' },
]

const SPACER_SIZE: SelectOption[] = [
  { value: 'spacer-xs', label: 'XS (5vw)' },
  { value: 'spacer-sm', label: 'SM (10vw)' },
  { value: 'spacer-md', label: 'MD (20vw)' },
  { value: 'spacer-lg', label: 'LG (30vw)' },
  { value: 'spacer-xl', label: 'XL (50vw)' },
]

// Disposición del bloque ícono+texto. La FILA es una única clase unificada
// (`mol-fila-icono`): su alineación la hereda del contenedor padre (centrado /
// izquierda), no de la clase. La COLUMNA apila ícono arriba + texto abajo.
const ICON_LAYOUT: SelectOption[] = [
  { value: 'mol-fila-icono', label: 'Fila (ícono + texto)' },
  { value: 'mol-columna-icono', label: 'Columna (ícono arriba)' },
]

// --- Modificadores de `mol-fila-icono` (solo aplican al layout en fila) ------
// Se modelan como selects cuyo `value` ES la clase CSS (vacío = sin la clase),
// combinables y aditivos (ver DOCUMENTACION-COMPONENTES-INAPP.md §7.2).
const FILA_ICON_POS: SelectOption[] = [
  { value: '', label: 'Centrado con el texto (default)' },
  { value: 'icono-arriba', label: 'Ícono arriba' },
]

const FILA_ORDER: SelectOption[] = [
  { value: '', label: 'Ícono a la izquierda (default)' },
  { value: 'invertir-orden', label: 'Ícono a la derecha' },
]

const FILA_INNER: SelectOption[] = [
  { value: '', label: 'Sin caja' },
  { value: 'inner-container', label: 'Caja con fondo (inner-container)' },
]

const FILA_INNER_COLOR: SelectOption[] = [
  { value: '', label: 'Sin color (transparente)' },
  { value: 'subtono-1', label: 'Subtono 1' },
  { value: 'subtono-2', label: 'Subtono 2' },
]

/** true si el bloque ícono+texto está en layout de fila (con modificadores). */
const isFilaIcono = (p: Props) => p.layout !== 'mol-columna-icono'

/** true si la fila tiene la caja (inner-container) activa — habilita los
 *  controles que solo tienen sentido con caja (color de fondo, radios). */
const isFilaInner = (p: Props) => isFilaIcono(p) && p.inner === 'inner-container'

/** Radio por defecto de cada esquina del inner-container (coincide con el
 *  `border-radius: 3vw` que trae la clase en el master). */
const INNER_RADIUS_DEFAULT = '3vw'

const GRID_COLS: SelectOption[] = [
  { value: 'grilla-2-cols', label: '2 columnas' },
  { value: 'grilla-3-cols', label: '3 columnas' },
  { value: 'grilla-4-cols', label: '4 columnas' },
]

const TEXT_GROUP_GAP: SelectOption[] = [
  { value: 'gap-xs', label: 'XS (2vw)' },
  { value: 'gap-sm', label: 'SM (3vw)' },
  { value: 'gap-md', label: 'MD (4vw)' },
  { value: 'gap-lg', label: 'LG (6vw)' },
]

/** Kinds que puede alojar la molécula "Grupo de texto" — ver `text-group`. */
export const TEXT_GROUP_ALLOWED_KINDS = ['logo', 'texto', 'tag']

export const CTA_STYLE: SelectOption[] = [
  { value: 'cta-default', label: 'Default (verde / auto)' },
  { value: 'cta-tema', label: 'Color del tema' },
  { value: 'cta-verde', label: 'Verde' },
  { value: 'cta-neon', label: 'Neón (rojo)' },
  { value: 'cta-pro', label: 'Pro (dorado)' },
  { value: 'cta-blanco', label: 'Blanco (degradado)' },
]

// --- URLs de ejemplo (Braze, cargan con CORS por el proxy en preview) -------

const EX_LOGO =
  'https://braze-images.com/appboy/communication/assets/image_assets/images/6a077fe38dcee50083835e76/original.jpg?1778876386'
const EX_PREMIO =
  'https://braze-images.com/appboy/communication/assets/image_assets/images/6a07801f416a3c0081793369/original.png?1778876446'
const EX_TAG =
  'https://braze-images.com/appboy/communication/assets/image_assets/images/6a04bb1698846c0083f563fa/original.png?1778694933'
const EX_ICON =
  'https://braze-images.com/appboy/communication/assets/svg_assets/files/69cd8b147369750063681a42/original.svg?1775078164'
const EX_BANNER =
  'https://braze-images.com/appboy/communication/assets/image_assets/images/69cae13bf4ecb0006354599f/original.png'

/** Une clases truthy en un solo string (evita dobles espacios). */
const cls = (...c: (string | undefined | false)[]) => c.filter(Boolean).join(' ')

function ctaHtml(p: Props, ctx: RenderCtx, textKey: string) {
  return `<div class="atomo-caja-cta"${ctx.root}>
        <a class="cta-base ${escAttr(p.style || 'cta-default')}" href="${ctx.href(p.href || '')}" onclick="brazeBridge.logClick('0');brazeBridge.closeMessage();return false;">
          <span class="txt-gradiente"${ctx.edit(textKey)}>${escHtml(p[textKey] ?? '')}</span>
        </a>
      </div>`
}

// ============================================================================
// CATÁLOGO
// ============================================================================

export const CATALOG: BlockDef[] = [
  // ------------------------------ ÁTOMOS ------------------------------------
  {
    id: 'texto',
    label: 'Texto',
    category: 'atomo',
    fields: [
      { key: 'text', label: 'Texto', kind: 'richtext' },
      { key: 'size', label: 'Tamaño', kind: 'select', options: SIZE_TEXT },
      { key: 'weight', label: 'Peso', kind: 'select', options: WEIGHT },
      { key: 'align', label: 'Alineación', kind: 'select', options: ALIGN },
    ],
    defaults: { text: 'Escribe tu texto aquí', size: 'text-h2', weight: 'bold', align: 'align-center' },
    // p.text es HTML de confianza (viene del editor WYSIWYG o de un
    // contenteditable rich, nunca de tecleo directo sin pasar por el DOM) —
    // NO se escapa, a diferencia del resto de bloques que usan texto plano.
    render: (p, ctx) =>
      `<span class="${cls(p.size, p.weight, p.align)}"${ctx.root}${ctx.edit('text', { rich: true })}>${p.text ?? ''}</span>`,
  },
  {
    id: 'imagen',
    label: 'Imagen',
    category: 'atomo',
    fields: [
      { key: 'src', label: 'Imagen (URL)', kind: 'url' },
      { key: 'family', label: 'Familia / tamaño', kind: 'select', options: IMG_FAMILY },
      { key: 'align', label: 'Alineación', kind: 'select', options: IMG_ALIGN },
    ],
    defaults: { src: EX_PREMIO, family: 'img-auto-md', align: 'align-center' },
    render: (p, ctx) =>
      `<div class="${cls(p.family, p.align)}"${ctx.root}><img src="${escAttr(ctx.img(p.src))}"></div>`,
  },
  {
    id: 'logo',
    label: 'Logo',
    category: 'atomo',
    fields: [
      { key: 'src', label: 'Logo (URL)', kind: 'url' },
      { key: 'variant', label: 'Forma', kind: 'select', options: LOGO_VARIANT },
    ],
    defaults: { src: EX_LOGO, variant: 'logo-cuadrado' },
    render: (p, ctx) =>
      `<div class="atomo-logo-wrapper"${ctx.root}><div class="${escAttr(p.variant || 'logo-cuadrado')}"><img src="${escAttr(ctx.img(p.src))}"></div></div>`,
  },
  {
    id: 'icono',
    label: 'Ícono',
    category: 'atomo',
    fields: [
      { key: 'src', label: 'Ícono (URL, SVG)', kind: 'url' },
      { key: 'size', label: 'Tamaño', kind: 'select', options: ICON_SIZE },
      { key: 'tint', label: 'Teñido', kind: 'select', options: ICON_TINT },
    ],
    defaults: { src: EX_ICON, size: 'icon-lg', tint: '' },
    render: (p, ctx) => {
      if (p.tint === 'icono-color-tema') {
        return `<span class="${cls('atomo-icono', p.size, 'icono-color-tema')}" style="--icono-url: url('${escAttr(ctx.img(p.src))}');" role="img" aria-label="Ícono"${ctx.root}></span>`
      }
      return `<img src="${escAttr(ctx.img(p.src))}" class="${cls('atomo-icono', p.size)}" alt="Ícono"${ctx.root}>`
    },
  },
  {
    id: 'tag',
    label: 'Tag / Píldora / Sello',
    category: 'atomo',
    fields: [
      { key: 'src', label: 'Imagen del tag (URL)', kind: 'url' },
      { key: 'variant', label: 'Tipo', kind: 'select', options: TAG_VARIANT },
    ],
    defaults: { src: EX_TAG, variant: 'pildora-tag-img' },
    render: (p, ctx) =>
      `<img src="${escAttr(ctx.img(p.src))}" class="${escAttr(p.variant || 'pildora-tag-img')}" alt="Tag"${ctx.root}>`,
  },
  {
    id: 'cta',
    label: 'Botón (CTA)',
    category: 'atomo',
    fields: [
      { key: 'text', label: 'Texto del botón', kind: 'text' },
      { key: 'href', label: 'Enlace (href)', kind: 'href' },
      { key: 'style', label: 'Color', kind: 'select', options: CTA_STYLE },
    ],
    defaults: { text: 'Lo quiero', href: 'https://', style: 'cta-default' },
    render: (p, ctx) => ctaHtml(p, ctx, 'text'),
  },
  {
    id: 'spacer',
    label: 'Espacio (spacer)',
    category: 'atomo',
    fields: [{ key: 'size', label: 'Alto', kind: 'select', options: SPACER_SIZE }],
    defaults: { size: 'spacer-md' },
    render: (p, ctx) => `<div class="${escAttr(p.size || 'spacer-md')}"${ctx.root}></div>`,
  },

  // ----------------------------- MOLÉCULAS ----------------------------------
  {
    id: 'text-group',
    label: 'Grupo de texto (título)',
    category: 'molecula',
    isGroup: true,
    allowedChildKinds: TEXT_GROUP_ALLOWED_KINDS,
    fields: [{ key: 'gap', label: 'Espacio entre elementos', kind: 'select', options: TEXT_GROUP_GAP }],
    defaults: { gap: 'gap-md' },
    render: (p, ctx, childrenHtml) =>
      `<div class="${cls('text-group', p.gap || 'gap-md')}"${ctx.root}>${childrenHtml ?? ''}</div>`,
  },
  {
    id: 'header-texto',
    label: 'Header (antetítulo + título)',
    category: 'molecula',
    fields: [
      { key: 'subtitle', label: 'Antetítulo', kind: 'text' },
      { key: 'title', label: 'Título', kind: 'text' },
    ],
    defaults: { subtitle: '¡Hoy es tu día de suerte!', title: '¡Aprovecha ya!' },
    render: (p, ctx) =>
      `<div class="text-group gap-md"${ctx.root}>
        <div class="text-group align-center">
          <span class="text-h3 regular"${ctx.edit('subtitle')}>${escHtml(p.subtitle)}</span>
          <span class="text-h2 bold text-destacado"${ctx.edit('title')}>${escHtml(p.title)}</span>
        </div>
      </div>`,
  },
  {
    id: 'icono-texto',
    label: 'Ícono + texto',
    category: 'molecula',
    fields: [
      { key: 'iconSrc', label: 'Ícono (URL)', kind: 'url' },
      { key: 'iconSize', label: 'Tamaño del ícono', kind: 'select', options: ICON_SIZE },
      { key: 'text', label: 'Texto', kind: 'text' },
      { key: 'layout', label: 'Disposición', kind: 'select', options: ICON_LAYOUT },
      // Modificadores de `mol-fila-icono` — visibles solo en layout de fila.
      { key: 'iconoArriba', label: 'Posición del ícono', kind: 'select', options: FILA_ICON_POS, showIf: isFilaIcono },
      { key: 'invertir', label: 'Orden', kind: 'select', options: FILA_ORDER, showIf: isFilaIcono },
      { key: 'inner', label: 'Caja de fondo', kind: 'select', options: FILA_INNER, showIf: isFilaIcono },
      // Estos solo tienen sentido con la caja (inner-container) activa.
      { key: 'innerColor', label: 'Color de la caja', kind: 'select', options: FILA_INNER_COLOR, showIf: isFilaInner },
      { key: 'radiusTL', label: 'Radio · esquina sup. izq.', kind: 'text', showIf: isFilaInner },
      { key: 'radiusTR', label: 'Radio · esquina sup. der.', kind: 'text', showIf: isFilaInner },
      { key: 'radiusBR', label: 'Radio · esquina inf. der.', kind: 'text', showIf: isFilaInner },
      { key: 'radiusBL', label: 'Radio · esquina inf. izq.', kind: 'text', showIf: isFilaInner },
    ],
    defaults: {
      iconSrc: EX_ICON,
      iconSize: 'icon-sm',
      text: 'Envío gratis en tu primer pedido.',
      layout: 'mol-fila-icono',
      iconoArriba: '',
      invertir: '',
      inner: '',
      innerColor: '',
      radiusTL: INNER_RADIUS_DEFAULT,
      radiusTR: INNER_RADIUS_DEFAULT,
      radiusBR: INNER_RADIUS_DEFAULT,
      radiusBL: INNER_RADIUS_DEFAULT,
    },
    render: (p, ctx) => {
      const icon = `<img src="${escAttr(ctx.img(p.iconSrc))}" class="${cls('atomo-icono', p.iconSize)}" alt="">`
      if (p.layout === 'mol-columna-icono') {
        return `<div class="mol-columna-icono"${ctx.root}>
        ${icon}
        <h3 class="text-h3 bold align-center"${ctx.edit('text')}>${escHtml(p.text)}</h3>
      </div>`
      }
      // Fila unificada: la alineación la da el contenedor padre; aquí solo se
      // acumulan los modificadores activos. El color de la caja y el radio por
      // esquina solo aplican si la caja (inner-container) está activa; el radio
      // se inyecta inline (orden CSS: sup-izq sup-der inf-der inf-izq) y pisa el
      // `border-radius: 3vw` uniforme de la clase.
      const hasInner = p.inner === 'inner-container'
      const innerColor = hasInner ? p.innerColor : ''
      const r = (v: string | undefined) => v || INNER_RADIUS_DEFAULT
      const radiusStyle = hasInner
        ? ` style="border-radius: ${escAttr(`${r(p.radiusTL)} ${r(p.radiusTR)} ${r(p.radiusBR)} ${r(p.radiusBL)}`)};"`
        : ''
      return `<div class="${cls('mol-fila-icono', p.iconoArriba, p.invertir, p.inner, innerColor)}"${radiusStyle}${ctx.root}>
        ${icon}
        <p class="text-body1 align-left regular"${ctx.edit('text')}>${escHtml(p.text)}</p>
      </div>`
    },
  },
  {
    id: 'grilla-logos',
    label: 'Grilla de logos',
    category: 'molecula',
    fields: [
      { key: 'cols', label: 'Columnas', kind: 'select', options: GRID_COLS },
      { key: 'logo1', label: 'Logo 1 (URL)', kind: 'url' },
      { key: 'logo2', label: 'Logo 2 (URL)', kind: 'url' },
      { key: 'logo3', label: 'Logo 3 (URL)', kind: 'url' },
      { key: 'logo4', label: 'Logo 4 (URL)', kind: 'url' },
      { key: 'logo5', label: 'Logo 5 (URL)', kind: 'url' },
      { key: 'logo6', label: 'Logo 6 (URL)', kind: 'url' },
    ],
    defaults: { cols: 'grilla-3-cols', logo1: EX_LOGO, logo2: EX_LOGO, logo3: EX_LOGO, logo4: '', logo5: '', logo6: '' },
    render: (p, ctx) => {
      const cells = ['logo1', 'logo2', 'logo3', 'logo4', 'logo5', 'logo6']
        .map((k) => p[k])
        .filter((u) => u && u.trim())
        .map((u) => `<div class="logo-cuadrado-fluido"><img src="${escAttr(ctx.img(u))}" alt="Logo"></div>`)
        .join('\n     ')
      return `<div class="${cls('mol-grilla-logos', p.cols)}"${ctx.root}>\n     ${cells}\n  </div>`
    },
  },
  {
    id: 'footer',
    label: 'Footer (CTA + legales)',
    category: 'molecula',
    fields: [
      { key: 'text', label: 'Texto del botón', kind: 'text' },
      { key: 'href', label: 'Enlace (href)', kind: 'href' },
      { key: 'style', label: 'Color del botón', kind: 'select', options: CTA_STYLE },
      { key: 'legal', label: 'Texto legal', kind: 'textarea' },
    ],
    defaults: { text: 'Activar ahora', href: 'https://', style: 'cta-default', legal: 'Aplican términos y condiciones.' },
    render: (p, ctx) =>
      `<div class="mol-footer"${ctx.root}>
        <div class="atomo-caja-cta">
          <a class="cta-base ${escAttr(p.style || 'cta-default')}" href="${ctx.href(p.href || '')}" onclick="brazeBridge.logClick('0');brazeBridge.closeMessage();return false;">
            <span class="txt-gradiente"${ctx.edit('text')}>${escHtml(p.text)}</span>
          </a>
        </div>
        <span class="text-legal align-center"${ctx.edit('legal')}>${escHtml(p.legal)}</span>
      </div>`,
  },

  // ---------------------------- ORGANISMOS ----------------------------------
  {
    id: 'deal-img',
    label: 'Deal · imagen de premio',
    category: 'organismo',
    fields: [
      { key: 'logoAliado', label: 'Logo del aliado (URL)', kind: 'url' },
      { key: 'imgPremio', label: 'Imagen del premio (URL)', kind: 'url' },
      { key: 'frame', label: 'Tamaño del marco', kind: 'select', options: DEAL_FRAME },
    ],
    defaults: { logoAliado: EX_LOGO, imgPremio: EX_PREMIO, frame: 'img-estatica-sm' },
    render: (p, ctx) =>
      `<div class="${cls(p.frame, 'org-caja-deal')}"${ctx.root}>
        <div class="atomo-logo-flotante"><img src="${escAttr(ctx.img(p.logoAliado))}"></div>
        <img src="${escAttr(ctx.img(p.imgPremio))}"/>
      </div>`,
  },
  {
    id: 'deal-html',
    label: 'Deal · banner + precios',
    category: 'organismo',
    fields: [
      { key: 'logoAliado', label: 'Logo del aliado (URL)', kind: 'url' },
      { key: 'tagTopRight', label: 'Tag de descuento', kind: 'text' },
      { key: 'imgBanner', label: 'Imagen del banner (URL)', kind: 'url' },
      { key: 'precioTachado', label: 'Precio tachado', kind: 'text' },
      { key: 'precioFinal', label: 'Precio final', kind: 'text' },
      { key: 'nombreProducto', label: 'Nombre del producto', kind: 'text' },
    ],
    defaults: {
      logoAliado: EX_LOGO,
      tagTopRight: '50% OFF',
      imgBanner: EX_BANNER,
      precioTachado: 'Antes $49.000',
      precioFinal: '$24.900',
      nombreProducto: 'Mactrio mediano Big Mac',
    },
    render: (p, ctx) =>
      `<div class="org-caja-deal-html"${ctx.root}>
        <div class="img-estatica-full">
          <div class="atomo-logo-flotante"><img src="${escAttr(ctx.img(p.logoAliado))}"></div>
          <div class="atomo-tag-top-right"${ctx.edit('tagTopRight')}>${escHtml(p.tagTopRight)}</div>
          <img src="${escAttr(ctx.img(p.imgBanner))}">
        </div>
        <div class="mol-fila-precios">
          <div class="columna-precio">
            <span class="text-body1 regular text-tachado"${ctx.edit('precioTachado')}>${escHtml(p.precioTachado)}</span>
            <span class="text-h2 heavy"${ctx.edit('precioFinal')}>${escHtml(p.precioFinal)}</span>
          </div>
          <div class="columna-producto">
            <span class="text-body1 regular"${ctx.edit('nombreProducto')}>${escHtml(p.nombreProducto)}</span>
          </div>
        </div>
      </div>`,
  },
  {
    id: 'caja-html-libre',
    label: 'Caja HTML libre',
    category: 'organismo',
    fields: [{ key: 'rawHtml', label: 'HTML libre', kind: 'html' }],
    defaults: {
      rawHtml:
        '\n  <div class="text-group gap-xs">\n    <p class="text-h3 bold align-center text-destacado">Tu contenido aquí</p>\n    <p class="text-body1 regular align-center">Cualquier combinación de átomos y moléculas.</p>\n  </div>\n',
    },
    render: (p, ctx) => `<div class="org-caja-html-libre"${ctx.root}>${p.rawHtml ?? ''}</div>`,
  },
]

export const CATALOG_BY_ID: Record<string, BlockDef> = Object.fromEntries(CATALOG.map((b) => [b.id, b]))

export const CATEGORIES: { key: BlockCategory; label: string }[] = [
  { key: 'atomo', label: 'Átomos' },
  { key: 'molecula', label: 'Moléculas' },
  { key: 'organismo', label: 'Organismos' },
]

export function blocksInCategory(cat: BlockCategory): BlockDef[] {
  return CATALOG.filter((b) => b.category === cat)
}

// ============================================================================
// FUENTE ÚNICA DE VERDAD DEL CONTRATO CON INAPP-MASTER (opción A de sync)
// ----------------------------------------------------------------------------
// Este archivo lo consumen DOS piezas:
//   1. scripts/sync-master.mjs  → valida que cada `selector` resuelva a 1 nodo
//      en su fragmento antes de desplegar (aborta el deploy si algo se rompió).
//   2. La app (render engine + PropertiesPanel) → usa `selector`, `type` y
//      `label` para inyectar valores y generar el formulario de edición.
//
// Cada componente mapea un fragmento HTML real del master. Para exponer un
// campo editable nuevo basta con añadir una línea a `fields` (o registrar un
// componente nuevo con su archivo y selectores). Es HTML como dato, no código.
// ============================================================================

/**
 * Tipos de campo:
 *  - 'text'      textContent del nodo
 *  - 'textarea'  igual que text pero UI multilínea
 *  - 'src'       atributo src (imágenes de Braze; se pega la URL)
 *  - 'href'      atributo href (CTA / enlaces)
 *  - 'html'      innerHTML del nodo (solo deal "HTML libre")
 *  - 'titleSplit' caso especial del título del header: reemplaza el nodo por
 *                 dos <span> (antes/después de raspar). Usa before/after.
 */

/** @type {import('./manifests').ComponentDef[]} */
export const COMPONENTS = [
  // ----------------------------- HEADERS ------------------------------------
  {
    id: 'header-text',
    kind: 'header',
    label: 'Solo texto',
    file: 'moleculas/header-text.html',
    fields: [
      { key: 'subtitle', label: 'Texto superior', type: 'text', selector: '.text-h3' },
      titleSplitField(),
    ],
    defaults: { subtitle: '¡Hoy es tu día de suerte!', titleBefore: 'Raspa y gana', titleAfter: '¡Ganaste!' },
  },
  {
    id: 'header-tag-text',
    kind: 'header',
    label: 'Píldora + texto',
    file: 'moleculas/header-tag-text.html',
    fields: [
      { key: 'tagImg', label: 'Imagen de la píldora (URL)', type: 'src', selector: 'img.pildora-tag-img' },
      { key: 'subtitle', label: 'Texto superior', type: 'text', selector: '.text-h3' },
      titleSplitField(),
    ],
    defaults: {
      tagImg: 'https://braze-images.com/appboy/communication/assets/image_assets/images/6a04bb1698846c0083f563fa/original.png?1778694933',
      subtitle: '¡Hoy es tu día de suerte!', titleBefore: 'Raspa y gana', titleAfter: '¡Ganaste!',
    },
  },
  {
    id: 'header-sello-text',
    kind: 'header',
    label: 'Sello + texto',
    file: 'moleculas/header-sello-text.html',
    fields: [
      { key: 'selloImg', label: 'Imagen del sello (URL)', type: 'src', selector: 'img.sellos-img' },
      { key: 'subtitle', label: 'Texto superior', type: 'text', selector: '.text-h3' },
      titleSplitField(),
    ],
    defaults: {
      selloImg: 'https://braze-images.com/appboy/communication/assets/image_assets/images/6a28e0edcb179b0085bef365/original.png?1781063917',
      subtitle: '¡Hoy es tu día de suerte!', titleBefore: 'Raspa y gana', titleAfter: '¡Ganaste!',
    },
  },
  {
    id: 'header-sello-text-tag',
    kind: 'header',
    label: 'Sello + texto + píldora',
    file: 'moleculas/header-sello-text-tag.html',
    fields: [
      { key: 'selloImg', label: 'Imagen del sello (URL)', type: 'src', selector: 'img.sellos-img' },
      { key: 'subtitle', label: 'Texto superior', type: 'text', selector: '.text-h3' },
      titleSplitField(),
      { key: 'tagImg', label: 'Imagen de la píldora (URL)', type: 'src', selector: 'img.pildora-tag-img' },
    ],
    defaults: {
      selloImg: 'https://braze-images.com/appboy/communication/assets/image_assets/images/6a28e0edcb179b0085bef365/original.png?1781063917',
      subtitle: '¡Hoy es tu día de suerte!', titleBefore: 'Raspa y gana', titleAfter: '¡Ganaste!',
      tagImg: 'https://braze-images.com/appboy/communication/assets/image_assets/images/6a04bb1698846c0083f563fa/original.png?1778694933',
    },
  },
  {
    id: 'header-logo-text',
    kind: 'header',
    label: 'Logo + texto',
    file: 'moleculas/header-logo-text.html',
    fields: [
      { key: 'logoImg', label: 'Imagen del logo (URL)', type: 'src', selector: '.logo-cuadrado img' },
      { key: 'subtitle', label: 'Texto superior', type: 'text', selector: '.text-h3' },
      titleSplitField(),
    ],
    defaults: {
      logoImg: 'https://braze-images.com/appboy/communication/assets/image_assets/images/6a077fe38dcee50083835e76/original.jpg?1778876386',
      subtitle: '¡Hoy es tu día de suerte!', titleBefore: 'Raspa y gana', titleAfter: '¡Ganaste!',
    },
  },
  {
    id: 'header-logo-text-tag',
    kind: 'header',
    label: 'Logo + texto + píldora',
    file: 'moleculas/header-logo-text-tag.html',
    fields: [
      { key: 'logoImg', label: 'Imagen del logo (URL)', type: 'src', selector: '.logo-cuadrado img' },
      { key: 'subtitle', label: 'Texto superior', type: 'text', selector: '.text-h3' },
      titleSplitField(),
      { key: 'tagImg', label: 'Imagen de la píldora (URL)', type: 'src', selector: 'img.pildora-tag-img' },
    ],
    defaults: {
      logoImg: 'https://braze-images.com/appboy/communication/assets/image_assets/images/6a077fe38dcee50083835e76/original.jpg?1778876386',
      subtitle: '¡Hoy es tu día de suerte!', titleBefore: 'Raspa y gana', titleAfter: '¡Ganaste!',
      tagImg: 'https://braze-images.com/appboy/communication/assets/image_assets/images/6a04bb1698846c0083f563fa/original.png?1778694933',
    },
  },

  // ------------------------------ DEALS -------------------------------------
  {
    id: 'deal-img',
    kind: 'deal',
    label: 'Imagen de premio',
    file: 'organismos/deal-img.html',
    fields: [
      { key: 'logoAliado', label: 'Logo del aliado (URL)', type: 'src', selector: '.atomo-logo-flotante img' },
      { key: 'imgPremio', label: 'Imagen del premio (URL)', type: 'src', selector: '.org-caja-deal > img' },
    ],
    defaults: {
      logoAliado: 'https://braze-images.com/appboy/communication/assets/image_assets/images/6a077fe38dcee50083835e76/original.jpg?1778876386',
      imgPremio: 'https://braze-images.com/appboy/communication/assets/image_assets/images/6a07801f416a3c0081793369/original.png?1778876446',
    },
  },
  {
    id: 'deal-html',
    kind: 'deal',
    label: 'Banner + precios',
    file: 'organismos/deal-html.html',
    fields: [
      { key: 'logoAliado', label: 'Logo del aliado (URL)', type: 'src', selector: '.atomo-logo-flotante img' },
      { key: 'tagTopRight', label: 'Tag de descuento', type: 'text', selector: '.atomo-tag-top-right' },
      { key: 'imgBanner', label: 'Imagen del banner (URL)', type: 'src', selector: '.img-estatica-full > img' },
      { key: 'precioTachado', label: 'Precio tachado', type: 'text', selector: '.text-tachado' },
      { key: 'precioFinal', label: 'Precio final', type: 'text', selector: '.columna-precio .text-h2' },
      { key: 'nombreProducto', label: 'Nombre del producto', type: 'text', selector: '.columna-producto span' },
    ],
    defaults: {
      logoAliado: 'https://braze-images.com/appboy/communication/assets/image_assets/images/6a077fe38dcee50083835e76/original.jpg?1778876386',
      tagTopRight: '50% OFF',
      imgBanner: 'https://braze-images.com/appboy/communication/assets/image_assets/images/69cae13bf4ecb0006354599f/original.png',
      precioTachado: 'Antes $49.000',
      precioFinal: '$24.900',
      nombreProducto: 'Mactrio mediano Big Mac',
    },
  },
  {
    id: 'org-caja-html-libre',
    kind: 'deal',
    label: 'HTML libre',
    file: 'organismos/org-caja-html-libre.html',
    fields: [
      { key: 'rawHtml', label: 'HTML libre', type: 'html', selector: '.org-caja-html-libre' },
    ],
    defaults: {
      rawHtml: '\n  <div class="text-group gap-xs">\n    <div class="img-auto-xs">\n      <img src="https://braze-images.com/appboy/communication/assets/image_assets/images/6a4554d55ef7bdf0d2332b3a/original.png?1782928596">\n    </div>\n    <p class="text-body1 regular">Hay más pedidos<br>y lana los <br/> <span class="text-destacado bold">{día_recomendado}</span></p>\n  </div>\n',
    },
  },
]

function titleSplitField() {
  return {
    key: 'title',
    type: 'titleSplit',
    selector: '.text-destacado',
    before: { key: 'titleBefore', label: 'Título (antes de raspar)' },
    after: { key: 'titleAfter', label: 'Título (después de raspar)' },
  }
}

// --- Opciones globales (curadas; los temas se sobreescriben con los detectados
//     dinámicamente en el CSS del master via master.meta.json) --------------

/** Fallback si no se pudo leer master.meta.json */
export const THEMES_FALLBACK = [
  'neon', 'beige', 'morado', 'turbo', 'turbo-rest', 'blanco',
  'pro-black', 'pro', 'celeste', 'rts-diamante', 'oscuro',
]

export const CTA_STYLES = [
  { value: 'default', label: 'Default (verde / auto)' },
  { value: 'tema', label: 'Color del tema' },
  { value: 'verde', label: 'Verde' },
  { value: 'neon', label: 'Neón (rojo)' },
  { value: 'pro', label: 'Pro (dorado)' },
  { value: 'blanco', label: 'Blanco (degradado)' },
]

export const LAYOUTS = [
  { value: 'inapp-center', label: 'Centrado' },
  { value: 'inapp-bottom', label: 'Abajo' },
  { value: 'inapp-top', label: 'Arriba' },
  { value: 'inapp-full-screen', label: 'Pantalla completa' },
]

export const OVERLAY_POSITIONS = [
  { value: 'none', label: 'Sin overlay' },
  { value: 'bottom', label: 'Inferior' },
  { value: 'top', label: 'Superior' },
  { value: 'center', label: 'Centro' },
  { value: 'full', label: 'Completo' },
  { value: 'top-bottom', label: 'Superior e inferior' },
]

export const OVERLAY_INTENSITIES = [
  { value: 'suave', label: 'Suave' },
  { value: 'fuerte', label: 'Fuerte' },
]

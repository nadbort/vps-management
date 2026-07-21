// ============================================================================
// Modelo de datos del tipo de inapp "Ruleta". A diferencia de Raspa y Gana no
// hay variantes de componente para elegir: la plantilla es fija (rueda con 4
// premios anclados top/left/right/bottom, igual que templates/ruleta.html).
// ============================================================================
import { z } from 'zod'
import { baseFields, baseDesignFields } from '../shared'

const prizeSchema = z.object({ iconUrl: z.string(), text: z.string() })
const ctaSchema = z.object({ text: z.string(), href: z.string(), style: z.string() })
const legalSchema = z.object({ text: z.string(), visible: z.boolean() })

export const ruletaSchema = z.object({
  ...baseFields,
  type: z.literal('ruleta'),
  header: z.object({ tagImg: z.string(), title: z.string() }),
  wheel: z.object({
    centerLogo: z.object({ enabled: z.boolean(), url: z.string() }),
    prizes: z.tuple([prizeSchema, prizeSchema, prizeSchema, prizeSchema]),
  }),
  spin: z.object({
    cta: z.object({ text: z.string(), style: z.string() }),
    legal: legalSchema,
  }),
  result: z.object({
    tagImg: z.string(),
    title: z.string(),
    logoAliado: z.string(),
    imgPremio: z.string(),
    cta: ctaSchema,
    legal: legalSchema,
  }),
})

export type RuletaDesign = z.infer<typeof ruletaSchema>

const ICON_DESCUENTO =
  'https://braze-images.com/appboy/communication/assets/svg_assets/files/6a35c20f50e93c0083934ec9/original.svg?1781907983'
const ICON_TACO =
  'https://braze-images.com/appboy/communication/assets/svg_assets/files/6a35c20f30b624008198b882/original.svg?1781907983'
const ICON_REPETIR =
  'https://braze-images.com/appboy/communication/assets/svg_assets/files/6a35c20f80efa30083cf0c20/original.svg?1781907983'

export function createRuletaDesign(name = 'Nueva Ruleta'): RuletaDesign {
  const base = baseDesignFields()
  return {
    ...base,
    meta: { ...base.meta, name },
    type: 'ruleta',
    // La ruleta del master siempre se usa a pantalla completa.
    layout: 'inapp-full-screen',
    header: {
      tagImg:
        'https://braze-images.com/appboy/communication/assets/image_assets/images/6a5fa754d985e50088052cbb/original.png?1784653652',
      title: 'Gira y gana',
    },
    wheel: {
      centerLogo: { enabled: false, url: '' },
      prizes: [
        { iconUrl: ICON_DESCUENTO, text: '5% OFF' },
        { iconUrl: ICON_DESCUENTO, text: '25% OFF' },
        { iconUrl: ICON_TACO, text: 'White people tacos a $24.9' },
        { iconUrl: ICON_REPETIR, text: 'Vuelve a participar' },
      ],
    },
    spin: {
      cta: { text: '¡Haz tu jugada!', style: 'default' },
      legal: { text: 'Aplican términos y condiciones.', visible: true },
    },
    result: {
      tagImg:
        'https://braze-images.com/appboy/communication/assets/svg_assets/files/6a35d33040eca40083a37442/original.svg?1781912368',
      title: '¡Ganaste!',
      logoAliado:
        'https://braze-images.com/appboy/communication/assets/image_assets/images/6a077fe38dcee50083835e76/original.jpg?1778876386',
      imgPremio:
        'https://braze-images.com/appboy/communication/assets/image_assets/images/6a394a61782c3c00b963013a/original.png?1782139488',
      cta: { text: 'Quiero mi premio', href: 'https://', style: 'default' },
      legal: { text: 'Aplican términos y condiciones.', visible: true },
    },
  }
}

/** Las 4 posiciones fijas de premio, en el orden del template del master. */
export const PRIZE_POSITIONS = ['top', 'left', 'right', 'bottom'] as const

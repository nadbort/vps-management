export interface PrizeSelector {
  icon: string
  text: string
}

export interface RuletaSelectors {
  headerTagImg: string
  headerTitle: string
  centerLogoWrap: string
  centerLogoImg: string
  prizes: { top: PrizeSelector; left: PrizeSelector; right: PrizeSelector; bottom: PrizeSelector }
  spinCtaLink: string
  spinCtaText: string
  spinLegal: string
  resultTagImg: string
  resultTitle: string
  resultLogoAliado: string
  resultImgPremio: string
  resultCtaLink: string
  resultCtaText: string
  resultLegal: string
}

export const RULETA_SELECTORS: RuletaSelectors
export const RULETA_CORE_CLASSES: string[]
export const RULETA_CORE_IDS: string[]
export function flattenSelectors(): { note: string; selector: string }[]

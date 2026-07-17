export type FieldType = 'text' | 'textarea' | 'src' | 'href' | 'html' | 'titleSplit'
export type ComponentKind = 'header' | 'deal'

export interface SimpleFieldDef {
  key: string
  label: string
  type: Exclude<FieldType, 'titleSplit'>
  selector: string
  placeholder?: string
}

export interface TitleSplitFieldDef {
  key: 'title'
  type: 'titleSplit'
  selector: string
  before: { key: string; label: string }
  after: { key: string; label: string }
}

export type FieldDef = SimpleFieldDef | TitleSplitFieldDef

export interface ComponentDef {
  id: string
  kind: ComponentKind
  label: string
  /** Ruta del fragmento relativa a la raíz de INAPP-MASTER. */
  file: string
  fields: FieldDef[]
  defaults: Record<string, string>
}

export interface Option {
  value: string
  label: string
}

export const COMPONENTS: ComponentDef[]
export const THEMES_FALLBACK: string[]
export const CTA_STYLES: Option[]
export const LAYOUTS: Option[]
export const OVERLAY_POSITIONS: Option[]
export const OVERLAY_INTENSITIES: Option[]

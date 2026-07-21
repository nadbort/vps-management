// ============================================================================
// REGISTRO DE TIPOS DE INAPP. Punto único donde se enchufa un tipo nuevo —
// ver ADDING_INAPP_TYPES.md en la raíz del proyecto para la guía paso a paso
// (incluye cómo generar el icono de la card con IA).
// ============================================================================
import type { ReactNode } from 'react'
import type { Design, RaspaDesign, RuletaDesign } from '../model'
import { createRaspaGanaDesign, createRuletaDesign } from '../model'
import type { BuildMode } from '../template/domUtils'
import * as raspaGanaRender from './raspaGana/render'
import * as raspaGanaExport from './raspaGana/export'
import { RaspaGanaProperties } from './raspaGana/PropertiesPanel'
import * as ruletaRender from './ruleta/render'
import * as ruletaExport from './ruleta/export'
import { RuletaProperties } from './ruleta/PropertiesPanel'
import raspaGanaIcon from '../assets/dashboard-icons/raspa-gana.png'
import ruletaIcon from '../assets/dashboard-icons/ruleta.png'

export interface InappTypeDef {
  id: Design['type']
  label: string
  description: string
  icon: ReactNode
  createDesign: (name?: string) => Design
  /** HTML que va dentro de `contenedor-padding-centrado` (el resto del
   *  documento lo arma buildDocument, es igual para todos los tipos). */
  buildInner: (design: any, mode: BuildMode) => string
  /** Script adicional para el final del <body> (igual para todos: se
   *  concatena en un único <script>). */
  bodyScript: (design: any, mode: BuildMode) => string
  isRevealed: (iframe: HTMLIFrameElement | null) => boolean
  applyRevealed: (doc: Document) => void
  PropertiesPanel: (props: { design: any }) => JSX.Element
}

export const REGISTRY: Record<Design['type'], InappTypeDef> = {
  'raspa-gana': {
    id: 'raspa-gana',
    label: 'Raspa y Gana',
    description: 'Tarjeta raspable: el usuario descubre un premio bajo la capa raspable.',
    icon: <img src={raspaGanaIcon} alt="" />,
    createDesign: (name) => createRaspaGanaDesign(name),
    buildInner: (d: RaspaDesign, mode) => raspaGanaRender.buildInner(d, mode),
    bodyScript: (d: RaspaDesign, mode) => raspaGanaRender.bodyScript(d, mode),
    isRevealed: raspaGanaExport.isRevealed,
    applyRevealed: raspaGanaExport.applyRevealed,
    PropertiesPanel: RaspaGanaProperties,
  },
  ruleta: {
    id: 'ruleta',
    label: 'Ruleta',
    description: 'Rueda giratoria con 4 premios: el usuario gira y descubre el resultado.',
    icon: <img src={ruletaIcon} alt="" />,
    createDesign: (name) => createRuletaDesign(name),
    buildInner: (d: RuletaDesign, mode) => ruletaRender.buildInner(d, mode),
    bodyScript: () => ruletaRender.bodyScript(),
    isRevealed: ruletaExport.isRevealed,
    applyRevealed: ruletaExport.applyRevealed,
    PropertiesPanel: RuletaProperties,
  },
}

export const TYPE_LIST = Object.values(REGISTRY)

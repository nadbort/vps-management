// ============================================================================
// REGISTRO DE TIPOS DE INAPP. Punto único donde se enchufa un tipo nuevo —
// ver ADDING_INAPP_TYPES.md en la raíz del proyecto para la guía paso a paso
// (incluye cómo generar el icono de la card con IA).
// ============================================================================
import type { ReactNode } from 'react'
import type { Design, RaspaDesign, RuletaDesign, EstaticoDesign } from '../model'
import { createRaspaGanaDesign, createRuletaDesign, createEstaticoDesign } from '../model'
import type { BuildMode } from '../template/domUtils'
import * as raspaGanaRender from './raspaGana/render'
import * as raspaGanaExport from './raspaGana/export'
import { RaspaGanaProperties } from './raspaGana/PropertiesPanel'
import * as ruletaRender from './ruleta/render'
import * as ruletaExport from './ruleta/export'
import { RuletaProperties } from './ruleta/PropertiesPanel'
import * as estaticoRender from './estatico/render'
import * as estaticoExport from './estatico/export'
import { EstaticoProperties } from './estatico/PropertiesPanel'
import raspaGanaIcon from '../assets/dashboard-icons/raspa-gana.png'
import ruletaIcon from '../assets/dashboard-icons/ruleta.png'

// Icono inline del inapp estático (canvas libre con bloques apilados). No usa
// la generación por IA de las otras cards para no depender de una API key;
// puede reemplazarse luego por un PNG generado con generate-dashboard-icons.mjs.
const EstaticoIcon = (
  <svg viewBox="0 0 72 72" width="72" height="72" fill="none" xmlns="http://www.w3.org/2000/svg" aria-hidden="true">
    <rect x="14" y="8" width="44" height="56" rx="6" fill="#2a2f3a" stroke="#4a5262" strokeWidth="2" />
    <rect x="22" y="16" width="28" height="8" rx="2" fill="#ff441f" />
    <rect x="22" y="30" width="28" height="12" rx="2" fill="#5a6270" />
    <rect x="22" y="48" width="28" height="8" rx="4" fill="#34c85a" />
  </svg>
)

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
  /** Clase del contenedor de contenido. Si se omite, buildDocument usa el
   *  default fijo `contenedor-padding-centrado gap-lg`. */
  containerClass?: (design: any) => string
  /** Si es true, buildDocument NO envuelve el innerHtml en un contenedor de
   *  contenido: el tipo emite sus propios contenedores (inapp estático). */
  rawContent?: boolean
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
  estatico: {
    id: 'estatico',
    label: 'Inapp estático',
    description: 'Canvas libre: arrastra, apila y edita bloques (textos, imágenes, CTAs, deals…) a tu gusto.',
    icon: EstaticoIcon,
    createDesign: (name) => createEstaticoDesign(name),
    buildInner: (d: EstaticoDesign, mode) => estaticoRender.buildInner(d, mode),
    bodyScript: () => estaticoRender.bodyScript(),
    isRevealed: estaticoExport.isRevealed,
    applyRevealed: estaticoExport.applyRevealed,
    PropertiesPanel: EstaticoProperties,
    rawContent: true,
  },
}

export const TYPE_LIST = Object.values(REGISTRY)

import type { LayerSpecification, SkySpecification, StyleSpecification } from 'maplibre-gl'
import {
  NIGHT_TREES,
  SUMMER,
  SUMMER_GOLDEN,
  SUMMER_NIGHT,
  SUMMER_NIGHT_TREES,
  SUMMER_TREES,
  WINTER,
  WINTER_NIGHT,
  winterStyle,
  type WinterPalette,
} from './winterStyle'

/**
 * The looks a reader can choose for the winter map (`docs/ski-hills.md`, Map looks). A look colours the ground:
 * snow, woods, water, roads, shade and sky. Runs, lifts, areas and the boundary keep their colours in all of them, as
 * a colour there is a sign to be read. A look is chosen for every hill at once, never by a hill. DOM-free.
 */
export const LOOK_IDS = ['winter', 'evergreen', 'golden', 'glacier', 'paper', 'night'] as const
export type LookId = (typeof LOOK_IDS)[number] | 'summer'

export interface SkiLook {
  id: LookId
  label: string
  palette: WinterPalette
  sky: SkySpecification
  /** Dark ground: names are lit, and the single trees are dimmed with it. */
  dark: boolean
  /** What the picture of the single trees is multiplied by. */
  trees?: string
}

const sky = (above: string, horizon: string, fog: string): SkySpecification => ({
  'sky-color': above,
  'horizon-color': horizon,
  'fog-color': fog,
  'sky-horizon-blend': 0.6,
  'horizon-fog-blend': 0.6,
  'fog-ground-blend': 0.75,
  'atmosphere-blend': 0,
})

/** Deep conifer green on warm snow: the woods, and the runs cut through them, stand out most. */
const EVERGREEN: WinterPalette = {
  snow: '#f5f6f0',
  groomed: '#ffffff',
  groomedEdge: '#8fa898',
  forest: '#86a78e',
  scrub: '#cddac8',
  open: '#f5f6f0',
  ice: '#e3edee',
  water: '#8bbdd0',
  waterText: '#2d6a83',
  road: '#dedbcf',
  roadCase: '#aaa693',
  building: '#dccdbd',
  buildingEdge: '#9f8c7a',
  place: '#42564a',
  shadow: 'rgba(66, 92, 88, 0.75)',
  steep: 'rgba(86, 110, 100, 0.14)',
  highlight: '#ffffff',
  contour: '#4d6b59',
}

/** Late sun: cream snow, violet shade and dusky woods. */
const GOLDEN: WinterPalette = {
  snow: '#fcf3e4',
  groomed: '#fffdf8',
  groomedEdge: '#cdb79c',
  forest: '#c0ab9d',
  scrub: '#e6d9cd',
  open: '#fcf3e4',
  ice: '#eeeaf0',
  water: '#a5bfd6',
  waterText: '#4a6b8c',
  road: '#e6d8c6',
  roadCase: '#b8a48c',
  building: '#dbc3b2',
  buildingEdge: '#a3846f',
  place: '#6b5648',
  shadow: 'rgba(112, 88, 150, 0.7)',
  steep: 'rgba(140, 106, 150, 0.14)',
  highlight: '#fff0cc',
  contour: '#8c6b4a',
}

/** Cold and clear: teal woods, deep water. */
const GLACIER: WinterPalette = {
  snow: '#eaf7f8',
  groomed: '#ffffff',
  groomedEdge: '#86b6bf',
  forest: '#93c0c1',
  scrub: '#c8e2e2',
  open: '#eaf7f8',
  ice: '#d3eef4',
  water: '#4fa3c2',
  waterText: '#1c6480',
  road: '#d0dfe2',
  roadCase: '#8fabb2',
  building: '#cfd5d6',
  buildingEdge: '#889a9f',
  place: '#2f5963',
  shadow: 'rgba(30, 98, 122, 0.7)',
  steep: 'rgba(50, 116, 138, 0.14)',
  highlight: '#ffffff',
  contour: '#26758a',
}

/** White and grey, for reading the runs alone or printing. */
const PAPER: WinterPalette = {
  snow: '#ffffff',
  groomed: '#ffffff',
  groomedEdge: '#b5b5b5',
  forest: '#d9dad8',
  scrub: '#efefed',
  open: '#ffffff',
  ice: '#f4f6f7',
  water: '#cddae1',
  waterText: '#5d7480',
  road: '#e4e4e2',
  roadCase: '#b9b9b6',
  building: '#dcdad7',
  buildingEdge: '#a3a19d',
  place: '#55585a',
  shadow: 'rgba(78, 80, 86, 0.65)',
  steep: 'rgba(100, 102, 108, 0.1)',
  highlight: '#ffffff',
  contour: '#7d7f82',
}

const LOOKS: Record<(typeof LOOK_IDS)[number], SkiLook> = {
  winter: {
    id: 'winter',
    label: 'Winter',
    palette: WINTER,
    sky: sky('#a8cbe4', '#f3f8fb', '#f7fafc'),
    dark: false,
  },
  evergreen: {
    id: 'evergreen',
    label: 'Evergreen',
    palette: EVERGREEN,
    sky: sky('#9fc6df', '#f4f6ee', '#f6f7f1'),
    dark: false,
  },
  golden: {
    id: 'golden',
    label: 'Golden hour',
    palette: GOLDEN,
    sky: sky('#b9b4d6', '#ffdcae', '#fdeeda'),
    dark: false,
  },
  glacier: {
    id: 'glacier',
    label: 'Glacier',
    palette: GLACIER,
    sky: sky('#7fbdd6', '#e3f5f8', '#ecf8f9'),
    dark: false,
  },
  paper: {
    id: 'paper',
    label: 'Paper',
    palette: PAPER,
    sky: sky('#e3e7ea', '#fafafa', '#ffffff'),
    dark: false,
  },
  night: {
    id: 'night',
    label: 'Night',
    palette: WINTER_NIGHT,
    sky: sky('#0d1526', '#2a3a58', '#2c3b56'),
    dark: true,
    trees: NIGHT_TREES,
  },
}
export const SKI_LOOKS: readonly SkiLook[] = LOOK_IDS.map((id) => LOOKS[id])

/** Summer's looks, one for each light. Two keep a winter look's id, so evening and night stay chosen over the seasons. */
export const SUMMER_LOOKS: readonly SkiLook[] = [
  {
    id: 'summer',
    label: 'Summer',
    palette: SUMMER,
    sky: sky('#8fc4e8', '#eef6ee', '#f1f6e6'),
    dark: false,
    trees: SUMMER_TREES,
  },
  { ...LOOKS.golden, palette: SUMMER_GOLDEN, trees: SUMMER_TREES },
  { ...LOOKS.night, palette: SUMMER_NIGHT, trees: SUMMER_NIGHT_TREES },
]
export const seasonLooks = (summer: boolean) => (summer ? SUMMER_LOOKS : SKI_LOOKS)

/** A stored look, or the season's first when it is missing, no longer offered or the other season's. */
export const skiLook = (id: string | null, summer = false): SkiLook =>
  seasonLooks(summer).find((look) => look.id === id) ?? seasonLooks(summer)[0]

/** How hard the slopes are shaded, times the hill's own `shading`. */
export const RELIEF_IDS = ['soft', 'normal', 'strong'] as const
export type ReliefId = (typeof RELIEF_IDS)[number]
const RELIEF: Record<ReliefId, number> = { soft: 0.5, normal: 1, strong: 1.8 }
export const skiRelief = (id: string | null): ReliefId => RELIEF_IDS.find((relief) => relief === id) ?? 'normal'
export const reliefShading = (shading: number, relief: ReliefId) => Math.min(1, shading * RELIEF[relief])

export const lookStyle = (base: StyleSpecification, look: SkiLook) => winterStyle(base, look.palette, look.dark)

export interface PaintChange {
  layer: string
  property: string
  /** Undefined puts the property back to MapLibre's own. */
  value: unknown
}

const paintOf = (layer: LayerSpecification | undefined) => (layer?.paint ?? {}) as Record<string, unknown>

/**
 * What to paint again to go from one look to another. Setting a whole new style would take the hill, its terrain and
 * its pictures off the map until all of it had loaded again.
 */
export function lookChanges(base: StyleSpecification, from: SkiLook, to: SkiLook): PaintChange[] {
  const before = new Map(lookStyle(base, from).layers.map((layer) => [layer.id, layer]))
  return lookStyle(base, to).layers.flatMap((layer) => {
    const old = paintOf(before.get(layer.id))
    const now = paintOf(layer)
    return [...new Set([...Object.keys(old), ...Object.keys(now)])]
      .filter((property) => JSON.stringify(old[property]) !== JSON.stringify(now[property]))
      .map((property) => ({ layer: layer.id, property, value: now[property] }))
  })
}

import type { LayerSpecification, StyleSpecification } from 'maplibre-gl'

/**
 * The app's light street map seen in winter, in the colours of the drawn trail map in
 * `vendor/hart-ski-hill`: snow with blue shade, grey-green woods, cool grey roads and warm houses,
 * so the runs carry the only strong colour. Every hill has these same colours. Trails and paths are
 * taken out: a basemap's own ski and bike lines would lie beside the hill's and read as more runs.
 *
 * It recolours whichever layers the style has by type and source layer, so a layer CARTO renames
 * keeps its own colour and nothing else breaks.
 */
export const WINTER = {
  snow: '#f1f5fb',
  groomed: '#ffffff',
  groomedEdge: '#a9bbd8',
  forest: '#b4c8c3',
  scrub: '#dae3e6',
  open: '#f1f5fb',
  ice: '#e3ecf6',
  water: '#a9cfe3',
  waterText: '#4b7f99',
  road: '#d3dae5',
  roadCase: '#a7b3c6',
  building: '#ded6d1',
  buildingEdge: '#a79f9f',
  place: '#56677a',
  shadow: 'rgba(96, 124, 176, 0.75)',
  steep: 'rgba(110, 138, 186, 0.12)',
  highlight: '#ffffff',
  contour: '#4a6ca0',
} as const

export type WinterPalette = Readonly<Record<keyof typeof WINTER, string>>

/**
 * The same map by night, for Field's dark map: dark blue ground lit from the same side. The runs, lifts and
 * boundary keep their colours, so `groomed` stays pale: a black run is read against it.
 */
export const WINTER_NIGHT: WinterPalette = {
  snow: '#35445f',
  groomed: '#d3dcea',
  groomedEdge: '#4d5f7d',
  forest: '#17282d',
  scrub: '#26363f',
  open: '#35445f',
  ice: '#3d4d6a',
  water: '#16384d',
  waterText: '#7fb4cc',
  road: '#56657e',
  roadCase: '#2c394c',
  building: '#565560',
  buildingEdge: '#787682',
  place: '#a9b8cb',
  shadow: 'rgba(2, 6, 15, 0.9)',
  steep: 'rgba(4, 9, 20, 0.2)',
  highlight: 'rgba(158, 187, 232, 0.6)',
  contour: '#8fabd6',
}

/**
 * The same map with the snow gone (`docs/ski-hills.md`, Summer): grass where the snow was, in the same three lights as
 * the painted trail map. The names of the colours stay, as each is still the same ground.
 */
export const SUMMER: WinterPalette = {
  snow: '#e6eecb',
  groomed: '#f3f7e2',
  groomedEdge: '#a7b888',
  forest: '#86ad78',
  scrub: '#c8dba8',
  open: '#e6eecb',
  ice: '#f4f8fb',
  water: '#8cc4de',
  waterText: '#266482',
  road: '#f0e8d8',
  roadCase: '#b7a88b',
  building: '#dcc0a9',
  buildingEdge: '#a08067',
  place: '#3d5340',
  shadow: 'rgba(52, 88, 66, 0.7)',
  steep: 'rgba(92, 110, 66, 0.14)',
  highlight: '#fffce8',
  contour: '#7a6a3c',
}
export const SUMMER_GOLDEN: WinterPalette = {
  ...SUMMER,
  snow: '#f7e6bb',
  groomed: '#fdf4dc',
  groomedEdge: '#c7ab72',
  forest: '#aca465',
  scrub: '#dfcf96',
  open: '#f7e6bb',
  ice: '#f8ecea',
  water: '#a5bfd0',
  waterText: '#40607c',
  road: '#f1dfc2',
  roadCase: '#bb9d74',
  building: '#dbb698',
  buildingEdge: '#a27c5c',
  place: '#5d4d33',
  shadow: 'rgba(104, 76, 120, 0.66)',
  steep: 'rgba(140, 104, 104, 0.14)',
  highlight: '#fff0c4',
  contour: '#86683a',
}

/** What the picture of the trees is multiplied by in summer: the snow on their boughs comes out as sunlit green. */
export const SUMMER_TREES = '#b4d992'

/** What Field's picture of the trees is multiplied by at night, or their snow outshines the runs. */
export const NIGHT_TREES = '#8297b4'

export const SUMMER_NIGHT: WinterPalette = {
  ...WINTER_NIGHT,
  snow: '#304239',
  groomed: '#c9d6cc',
  groomedEdge: '#4b6155',
  forest: '#14251e',
  scrub: '#23352a',
  open: '#304239',
  place: '#a9bcb0',
  steep: 'rgba(4, 12, 10, 0.2)',
  highlight: 'rgba(166, 200, 186, 0.5)',
  contour: '#93b29e',
}
export const SUMMER_NIGHT_TREES = '#627f68'

const FOREST = ['wood', 'forest', 'nature_reserve', 'national_park', 'park', 'protected_area']
const SCRUB = ['scrub', 'heath', 'wetland']
const ICE = ['glacier', 'snow', 'ice']
const HIDDEN = /path|boundary_county|park_|landuse|poi_|housenumber/

const landcover = (source: string, palette: WinterPalette): LayerSpecification => ({
  id: 'landcover',
  type: 'fill',
  source,
  'source-layer': 'landuse',
  filter: [
    'in',
    ['get', 'kind'],
    ['literal', [...FOREST.slice(0, 2), ...SCRUB, ...ICE, 'grass', 'grassland', 'meadow']],
  ],
  paint: {
    'fill-color': [
      'match',
      ['get', 'kind'],
      FOREST.slice(0, 2),
      palette.forest,
      SCRUB,
      palette.scrub,
      ICE,
      palette.ice,
      palette.open,
    ],
    'fill-antialias': false,
  },
})

/** `dark` ground: every other name (roads, parks) is lit as the places are, or it would be grey in a white box. */
export function winterStyle(
  base: StyleSpecification,
  palette: WinterPalette = WINTER,
  dark = false,
): StyleSpecification {
  const layers = base.layers.flatMap((layer): LayerSpecification[] => {
    if (layer.type === 'background') return [{ ...layer, paint: { ...layer.paint, 'background-color': palette.snow } }]
    if (layer.id === 'landcover' && 'source' in layer) return [landcover(layer.source as string, palette)]
    if (HIDDEN.test(layer.id)) return []
    const part = 'source-layer' in layer ? layer['source-layer'] : undefined
    if (layer.type === 'fill' && part === 'water' && layer.id !== 'water_shadow')
      return [{ ...layer, paint: { ...layer.paint, 'fill-color': palette.water } }]
    if (layer.type === 'line' && part === 'water')
      return [{ ...layer, paint: { ...layer.paint, 'line-color': palette.water } }]
    if (layer.type === 'fill' && part === 'buildings')
      return [
        {
          ...layer,
          paint: { ...layer.paint, 'fill-color': palette.building, 'fill-outline-color': palette.buildingEdge },
        },
      ]
    if (layer.type === 'line' && part === 'roads' && /_case/.test(layer.id))
      return [{ ...layer, paint: { ...layer.paint, 'line-color': palette.roadCase } }]
    if (layer.type === 'line' && part === 'roads' && /_fill/.test(layer.id))
      return [{ ...layer, paint: { ...layer.paint, 'line-color': palette.road } }]
    if (layer.type === 'symbol') {
      const color = part === 'water' ? palette.waterText : part === 'places' || dark ? palette.place : undefined
      return [
        color ? { ...layer, paint: { ...layer.paint, 'text-color': color, 'text-halo-color': palette.snow } } : layer,
      ]
    }
    return [layer]
  })
  return { ...base, layers }
}

/** The relief and contours go over the ground's colour and under water, roads and everything after. */
export function reliefPlace(layerIds: readonly string[]): string | undefined {
  const ground = layerIds.indexOf('landcover')
  return ground < 0 ? undefined : layerIds[ground + 1]
}

/** Metres between lines, and between the heavier ones, from each zoom up. A 50 m hill needs the 5 m lines. */
export const WINTER_INTERVALS: Record<number, [number, number]> = {
  11: [100, 500],
  13: [50, 250],
  14: [20, 100],
  15: [10, 50],
  16: [5, 25],
}

/** The website styles vector tiles. Field draws the same intervals and labels
 * from an on-device GeoJSON source, with its native map's glyph stack. */
export const CONTOUR_LABEL_ZOOM = 13
export const contourLinePaint = (major: boolean, palette: WinterPalette = WINTER) => ({
  'line-color': palette.contour,
  'line-width': major ? 0.9 : 0.5,
  'line-opacity': major ? 0.5 : 0.28,
})
export const contourLabelPaint = (palette: WinterPalette = WINTER) => ({
  'text-color': palette.contour,
  'text-halo-color': palette.snow,
  'text-halo-width': 1.2,
})
export const contourLabelLayout = (font: string[]) => ({
  'symbol-placement': 'line' as const,
  'symbol-spacing': 420,
  'text-field': ['concat', ['to-string', ['get', 'ele']], ' m'] as ['concat', ['to-string', ['get', string]], string],
  'text-font': font,
  'text-size': 10,
})

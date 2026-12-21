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

const FOREST = ['wood', 'forest', 'nature_reserve', 'national_park', 'park', 'protected_area']
const SCRUB = ['scrub', 'heath', 'wetland']
const ICE = ['glacier', 'snow', 'ice']
const HIDDEN = /path|boundary_county|park_|landuse|poi_|housenumber/

const landcover = (source: string): LayerSpecification => ({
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
      WINTER.forest,
      SCRUB,
      WINTER.scrub,
      ICE,
      WINTER.ice,
      WINTER.open,
    ],
    'fill-antialias': false,
  },
})

export function winterStyle(base: StyleSpecification): StyleSpecification {
  const layers = base.layers.flatMap((layer): LayerSpecification[] => {
    if (layer.type === 'background') return [{ ...layer, paint: { ...layer.paint, 'background-color': WINTER.snow } }]
    if (layer.id === 'landcover' && 'source' in layer) return [landcover(layer.source as string)]
    if (HIDDEN.test(layer.id)) return []
    const part = 'source-layer' in layer ? layer['source-layer'] : undefined
    if (layer.type === 'fill' && part === 'water' && layer.id !== 'water_shadow')
      return [{ ...layer, paint: { ...layer.paint, 'fill-color': WINTER.water } }]
    if (layer.type === 'line' && part === 'water')
      return [{ ...layer, paint: { ...layer.paint, 'line-color': WINTER.water } }]
    if (layer.type === 'fill' && part === 'buildings')
      return [
        {
          ...layer,
          paint: { ...layer.paint, 'fill-color': WINTER.building, 'fill-outline-color': WINTER.buildingEdge },
        },
      ]
    if (layer.type === 'line' && part === 'roads' && /_case/.test(layer.id))
      return [{ ...layer, paint: { ...layer.paint, 'line-color': WINTER.roadCase } }]
    if (layer.type === 'line' && part === 'roads' && /_fill/.test(layer.id))
      return [{ ...layer, paint: { ...layer.paint, 'line-color': WINTER.road } }]
    if (layer.type === 'symbol') {
      const color = part === 'water' ? WINTER.waterText : part === 'places' ? WINTER.place : undefined
      return [
        color ? { ...layer, paint: { ...layer.paint, 'text-color': color, 'text-halo-color': WINTER.snow } } : layer,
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
export const contourLinePaint = (major: boolean) => ({
  'line-color': WINTER.contour,
  'line-width': major ? 0.9 : 0.5,
  'line-opacity': major ? 0.5 : 0.28,
})
export const contourLabelPaint = {
  'text-color': WINTER.contour,
  'text-halo-color': WINTER.snow,
  'text-halo-width': 1.2,
}
export const contourLabelLayout = (font: string[]) => ({
  'symbol-placement': 'line' as const,
  'symbol-spacing': 420,
  'text-field': ['concat', ['to-string', ['get', 'ele']], ' m'] as ['concat', ['to-string', ['get', string]], string],
  'text-font': font,
  'text-size': 10,
})

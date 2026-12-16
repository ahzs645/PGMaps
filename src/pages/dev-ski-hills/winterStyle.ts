import type { LayerSpecification, StyleSpecification } from 'maplibre-gl'

/**
 * The app's light street map seen in winter: snow-white ground, forest in pale blue, blue water and
 * quiet grey roads, so the runs carry the only strong colour. Trails and paths are taken out: a
 * basemap's own ski and bike lines would lie beside the hill's and read as more runs.
 *
 * It recolours whichever layers the style has by type and source layer, so a layer CARTO renames
 * keeps its own colour and nothing else breaks.
 */
export const WINTER = {
  snow: '#ffffff',
  forest: 'rgba(183, 212, 232, 0.62)',
  scrub: 'rgba(214, 231, 241, 0.6)',
  open: 'rgba(240, 247, 251, 0.7)',
  ice: 'rgba(219, 232, 240, 0.8)',
  water: '#a9cfe3',
  waterText: '#4b7f99',
  road: '#ffffff',
  roadCase: '#d3d9de',
  building: '#d9dee3',
  place: '#56677a',
  shadow: 'rgba(52, 84, 112, 0.55)',
  steep: 'rgba(52, 84, 112, 0.2)',
  highlight: '#ffffff',
  contour: '#6d8597',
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
      return [{ ...layer, paint: { ...layer.paint, 'fill-color': WINTER.building } }]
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

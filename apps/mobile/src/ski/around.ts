import type { LayerSpecification } from '@maplibre/maplibre-react-native'
import { ONLINE_LABEL_FONT } from '@/lib/fieldNotes/streetStyle'
import { WINTER, type WinterPalette } from '@/pages/dev-ski-hills/winterStyle'

/**
 * The country round the hill from the online street map, in the hill's own colours, as `winterStyle.ts` recolours the
 * website's. A saved hill has its own ground, so with no signal these are simply not drawn and the mountains remain.
 * OpenFreeMap's tiles are OpenMapTiles': its layer and class names, not CARTO's.
 */
export const AROUND = 'ski-around'
export const AROUND_URL = 'https://tiles.openfreemap.org/planet'

type Layer = Extract<LayerSpecification, { source: string }>
const layer = (id: string, sourceLayer: string, rest: object) =>
  ({ id: AROUND + '-' + id, source: AROUND, 'source-layer': sourceLayer, ...rest }) as Layer
const classIs = (...classes: string[]) => ['in', ['get', 'class'], ['literal', classes]]
const name = ['coalesce', ['get', 'name:en'], ['get', 'name']]

/** Each group goes under the named layer of the trail map: woods under the shading, lakes and roads over it. */
export function aroundLayers(shown: boolean, palette: WinterPalette = WINTER) {
  const visibility = shown ? 'visible' : 'none'
  const fill = (id: string, sourceLayer: string, color: string, filter?: unknown) =>
    layer(id, sourceLayer, {
      type: 'fill',
      ...(filter ? { filter } : {}),
      layout: { visibility },
      paint: { 'fill-color': color, 'fill-antialias': false },
    })
  const line = (id: string, sourceLayer: string, color: string, widths: number[], filter: unknown, minzoom: number) =>
    layer(id, sourceLayer, {
      type: 'line',
      filter,
      minzoom,
      layout: { visibility, 'line-cap': 'round', 'line-join': 'round' },
      paint: { 'line-color': color, 'line-width': ['interpolate', ['exponential', 1.4], ['zoom'], ...widths] },
    })
  const label = (id: string, sourceLayer: string, rest: { layout: object; minzoom: number; filter?: unknown }) =>
    layer(id, sourceLayer, {
      ...rest,
      type: 'symbol',
      layout: { visibility, 'text-field': name, 'text-font': ONLINE_LABEL_FONT, ...rest.layout },
      paint: {
        'text-color': sourceLayer === 'place' ? palette.place : palette.waterText,
        'text-halo-color': palette.snow,
        'text-halo-width': 1.4,
      },
    })
  const major = classIs('motorway', 'trunk', 'primary')
  const minor = classIs('secondary', 'tertiary', 'minor', 'service', 'rail')
  const point = ['==', ['geometry-type'], 'Point']
  return {
    ground: [
      fill('wood', 'landcover', palette.forest, classIs('wood')),
      fill('scrub', 'landcover', palette.scrub, classIs('wetland')),
      fill('ice', 'landcover', palette.ice, classIs('ice')),
    ],
    over: [
      fill('water', 'water', palette.water),
      line('stream', 'waterway', palette.water, [9, 0.6, 14, 1.8, 18, 8], ['!=', ['get', 'brunnel'], 'tunnel'], 9),
      line('minor-case', 'transportation', palette.roadCase, [12, 0.8, 14, 2.6, 18, 15], minor, 12),
      line('major-case', 'transportation', palette.roadCase, [7, 1.2, 12, 3, 14, 5, 18, 22], major, 7),
      line('minor', 'transportation', palette.road, [12, 0.5, 14, 1.8, 18, 13], minor, 12),
      line('major', 'transportation', palette.road, [7, 0.7, 12, 2, 14, 3.8, 18, 20], major, 7),
      layer('building', 'building', {
        type: 'fill',
        minzoom: 14,
        layout: { visibility },
        paint: { 'fill-color': palette.building, 'fill-outline-color': palette.buildingEdge },
      }),
    ],
    names: [
      label('stream-name', 'waterway', {
        minzoom: 11,
        layout: { 'symbol-placement': 'line', 'symbol-spacing': 350, 'text-size': 11, 'text-letter-spacing': 0.05 },
      }),
      label('water-name', 'water_name', {
        minzoom: 9,
        filter: point,
        layout: { 'text-size': 11, 'text-max-width': 7 },
      }),
      label('place', 'place', {
        minzoom: 7,
        filter: classIs('city', 'town', 'village', 'hamlet', 'suburb'),
        layout: {
          'text-size': ['match', ['get', 'class'], ['city', 'town'], 15, 12],
          'text-max-width': 8,
          'symbol-sort-key': ['get', 'rank'],
        },
      }),
    ],
  }
}

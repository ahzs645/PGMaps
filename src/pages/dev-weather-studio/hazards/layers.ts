import type { LayerSpecification } from 'maplibre-gl'
import { pictureInk } from '@/lib/theme/picture'
import type { HazardId } from './catalog'

export const sourceId = (id: HazardId) => 'weather-studio-hazards-' + id

// A source can outlive a clock tick. Capture checks this publication marker
// alongside MapLibre's loaded status before drawing a replay frame.
interface HazardStamp {
  asOf: number | null
  motionEstimate: boolean
}
const stamps = new WeakMap<object, HazardStamp>()
export function setHazardStamp(source: object | undefined, stamp: HazardStamp) {
  if (source) stamps.set(source, stamp)
}
export function getHazardStamp(source: object | undefined) {
  return source && stamps.get(source)
}

/** The WPC service identifies the front type but supplies no vector for motion.
 * Use line colours, alternating bands and type labels instead of inferring it. */
export function hazardLayers(id: HazardId, light = false): LayerSpecification[] {
  const { text, halo } = pictureInk(light)
  const source = sourceId(id)
  const layers: LayerSpecification[] = []
  const color = ['get', 'color'] as ['get', string]
  // This classified surface belongs beneath the individual incident outlines.
  if (id === 'fire-danger')
    return [
      {
        id: source + '-areas',
        source,
        type: 'fill',
        paint: { 'fill-color': color, 'fill-opacity': 0.55, 'fill-outline-color': 'rgba(145,156,168,0.32)' },
      },
    ]
  const points = ['earthquakes', 'hurricanes', 'wildfires', 'hotspots', 'tropical-axes'].includes(id)
  const paths = ['fronts', 'hurricanes', 'tropical-axes'].includes(id)
  const polygons = id === 'hurricanes' || id === 'fire-perimeters' || id.startsWith('warnings-')
  if (polygons)
    layers.push(
      {
        id: source + '-areas',
        source,
        type: 'fill',
        filter: ['==', ['geometry-type'], 'Polygon'],
        paint: { 'fill-color': color, 'fill-opacity': id === 'hurricanes' ? 0.28 : 0.18 },
      },
      {
        id: source + '-boundaries',
        source,
        type: 'line',
        filter: ['==', ['geometry-type'], 'Polygon'],
        paint: { 'line-color': color, 'line-width': 1.35, 'line-opacity': 0.88 },
      },
    )
  if (paths) {
    layers.push(
      {
        id: source + '-shadow',
        source,
        type: 'line',
        filter: ['all', ['==', ['geometry-type'], 'LineString'], ['!', ['has', 'ensemble']]],
        paint: { 'line-color': '#061223', 'line-width': 5, 'line-opacity': 0.6 },
      },
      {
        id: source + '-track',
        source,
        type: 'line',
        filter: ['all', ['==', ['geometry-type'], 'LineString'], ['!=', ['get', 'line'], 'dashed']],
        paint: {
          'line-color': color,
          'line-width': ['match', ['get', 'ensemble'], 'member', 1.2, 'control', 1.9, 2.6],
          'line-opacity': ['case', ['==', ['get', 'ensemble'], 'member'], 0.52, 1],
        },
      },
      {
        id: source + '-dashes',
        source,
        type: 'line',
        filter: ['==', ['get', 'line'], 'dashed'],
        paint: { 'line-color': color, 'line-width': 2.6, 'line-dasharray': [3, 2] },
      },
    )
    if (id === 'fronts')
      layers.push({
        id: source + '-stationary',
        source,
        type: 'line',
        filter: ['==', ['get', 'line'], 'stationary'],
        paint: { 'line-color': '#ff667b', 'line-width': 2.6, 'line-dasharray': [6, 6] },
      })
  }
  if (points)
    layers.push(
      {
        id: source + '-halo',
        source,
        type: 'circle',
        filter: ['all', ['==', ['geometry-type'], 'Point'], ['!', ['has', 'ensemble']]],
        paint: {
          'circle-color': color,
          'circle-radius': ['*', ['get', 'radius'], 1.95],
          'circle-opacity': 0.22,
          'circle-blur': 0.3,
        },
      },
      {
        id: source + '-points',
        source,
        type: 'circle',
        filter: ['==', ['geometry-type'], 'Point'],
        paint: {
          'circle-color': color,
          'circle-radius': ['get', 'radius'],
          'circle-stroke-width': id === 'hotspots' ? 0.65 : 1.4,
          'circle-stroke-color': '#061223',
          'circle-opacity': 0.96,
        },
      },
    )
  if (paths || id === 'earthquakes') {
    for (const line of [false, true]) {
      if (line ? !paths : !points) continue
      layers.push({
        id: source + (line ? '-line-labels' : '-labels'),
        type: 'symbol',
        source,
        filter: ['all', ['has', 'label'], ['==', ['geometry-type'], line ? 'LineString' : 'Point']],
        layout: {
          'symbol-placement': line ? 'line' : 'point',
          'text-field': ['get', 'label'],
          'text-font': ['Arial Bold', 'sans-serif'],
          'text-size': 12,
          'text-offset': [0, line ? 0 : 1.45],
          'symbol-spacing': 260,
          'text-padding': 5,
          'symbol-sort-key': ['-', 0, ['get', 'radius']],
        },
        paint: { 'text-color': text, 'text-halo-color': halo, 'text-halo-width': 2.2 },
      })
    }
  }
  return layers
}

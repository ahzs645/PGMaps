import type { StyleSpecification } from 'maplibre-gl'
import { withBase } from '@/lib/dataUrl'
import roadUrl from './roads.geojson?url'

export const osmCredit = '<a href="https://www.openstreetmap.org/copyright">© OpenStreetMap contributors</a>'

/**
 * Fixed geographic context for the trip and frame maps. MapLibre reads and
 * tiles this once per map. The portable build embeds the same URL as data.
 * Keep these lines below the story and out of the click targets and exports.
 * See scripts/michael-simulator/roads.py for coverage and licence.
 */
export function addRoadContext(style: StyleSpecification) {
  const source = 'nevada-roads'
  style.sources[source] = { type: 'geojson', data: withBase(roadUrl), attribution: osmCredit }
  const layout = { 'line-join': 'round', 'line-cap': 'round' } as const
  style.layers.push(
    {
      id: 'roads-track',
      type: 'line',
      source,
      layout,
      minzoom: 9,
      filter: ['==', ['get', 'kind'], 'track'],
      paint: {
        'line-color': '#d1dbd1',
        'line-opacity': ['interpolate', ['linear'], ['zoom'], 9, 0, 11, 0.37, 15, 0.6],
        'line-width': ['interpolate', ['linear'], ['zoom'], 9, 0.75, 15, 1.55],
        'line-dasharray': [2.5, 3],
      },
    },
    {
      id: 'roads-street',
      type: 'line',
      source,
      layout,
      minzoom: 10,
      filter: ['==', ['get', 'kind'], 'street'],
      paint: {
        'line-color': '#d1dbd1',
        'line-opacity': ['interpolate', ['linear'], ['zoom'], 10, 0, 12, 0.43, 15, 0.64],
        'line-width': ['interpolate', ['linear'], ['zoom'], 10, 0.8, 15, 1.75],
      },
    },
    {
      id: 'roads-highway',
      type: 'line',
      source,
      layout,
      minzoom: 7,
      filter: ['==', ['get', 'kind'], 'highway'],
      paint: {
        'line-color': '#f7f2d9',
        'line-opacity': ['interpolate', ['linear'], ['zoom'], 7, 0, 9, 0.38, 13, 0.7],
        'line-width': ['interpolate', ['linear'], ['zoom'], 7, 0.7, 11, 1.35, 15, 2.8],
      },
    },
  )
}

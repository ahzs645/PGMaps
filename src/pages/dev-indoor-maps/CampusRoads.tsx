import { useEffect } from 'react'
import type { ExpressionSpecification, LayerSpecification } from 'maplibre-gl'
import { useMap } from '@/components/ui/map'
import roadsUrl from './campus-roads.json?url'

const SOURCE = 'campus-roads'
/** The basemap's fill of minor roads. Before it, a road covers the edges of the one it joins and lies under its middle. */
const ROAD_FILL = 'road_minor_fill'
/** The basemap's first layer over its roads. */
const OVER_ROADS = 'building'

// The colours of a minor road, such as Campus Ring Road, in the basemap. Where people walk is a tone apart from it.
const LIGHT = {
  ...{ road: '#fdfdfd', edge: '#dddddd', walk: '#e7e8e3', kerb: '#cfd2cc', bar: '#b9bfbc' },
  ...{ garden: '#e3ecd8', bed: '#cfdfbd', water: '#b9d3dc', track: '#ece9dd', plot: '#c9bfa8' },
}
const DARK = {
  ...{ road: '#414758', edge: '#414758', walk: '#2f3645', kerb: '#4b5366', bar: '#9aa5b5' },
  ...{ garden: '#1f2f2b', bed: '#2b4238', water: '#1c3a4c', track: '#2a3338', plot: '#5a5547' },
}

const only = (...kinds: string[]): ExpressionSpecification => ['in', ['get', 'kind'], ['literal', kinds]]
const layers = (tones: typeof LIGHT): [layer: LayerSpecification, before: string][] => {
  const paved = only('road', 'parking')
  const base = { source: SOURCE, minzoom: 15 }
  return [
    [
      {
        ...base,
        id: 'campus-gardens',
        type: 'fill',
        // The ground under the rest of a garden.
        filter: only('garden'),
        paint: { 'fill-color': tones.garden },
      },
      ROAD_FILL,
    ],
    [
      {
        ...base,
        id: 'campus-garden-parts',
        type: 'fill',
        filter: only('bed', 'water', 'track'),
        paint: { 'fill-color': ['match', ['get', 'kind'], 'bed', tones.bed, 'water', tones.water, tones.track] },
      },
      ROAD_FILL,
    ],
    [
      {
        ...base,
        id: 'campus-roads-case',
        type: 'line',
        filter: paved,
        paint: { 'line-color': tones.edge, 'line-width': 2 },
      },
      ROAD_FILL,
    ],
    [{ ...base, id: 'campus-roads-fill', type: 'fill', filter: paved, paint: { 'fill-color': tones.road } }, ROAD_FILL],
    [
      {
        ...base,
        id: 'campus-walks-kerb',
        type: 'line',
        filter: only('walk'),
        paint: { 'line-color': tones.kerb, 'line-width': ['interpolate', ['linear'], ['zoom'], 16, 0.5, 19, 2] },
      },
      ROAD_FILL,
    ],
    [
      { ...base, id: 'campus-walks-fill', type: 'fill', filter: only('walk'), paint: { 'fill-color': tones.walk } },
      ROAD_FILL,
    ],
    [
      {
        ...base,
        id: 'campus-garden-plots',
        type: 'fill',
        minzoom: 17,
        filter: only('plot'),
        paint: { 'fill-color': tones.plot },
      },
      ROAD_FILL,
    ],
    [
      {
        ...base,
        id: 'campus-crossings',
        type: 'fill',
        minzoom: 16.5,
        filter: only('crossing'),
        paint: { 'fill-color': tones.bar },
      },
      OVER_ROADS,
    ],
  ]
}

/**
 * Roads, parking lots, sidewalks, crosswalks and the botanical garden that the basemap does not have, as part of its own.
 * Campus Ring Road is there at its real width: the basemap's stops growing at zoom 18.
 */
export function CampusRoads({ dark }: { dark: boolean }) {
  const { map, isLoaded } = useMap()
  useEffect(() => {
    if (!map || !isLoaded || !map.getLayer(ROAD_FILL) || map.getSource(SOURCE)) return
    map.addSource(SOURCE, { type: 'geojson', data: roadsUrl, tolerance: 0 })
    const added = layers(dark ? DARK : LIGHT)
    for (const [layer, before] of added) map.addLayer(layer, map.getLayer(before) ? before : undefined)
    return () => {
      for (const [{ id }] of added) if (map.getLayer(id)) map.removeLayer(id)
      if (map.getSource(SOURCE)) map.removeSource(SOURCE)
    }
  }, [map, isLoaded, dark])
  return null
}

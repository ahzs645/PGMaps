import { useEffect } from 'react'
import type { ExpressionSpecification, LayerSpecification } from 'maplibre-gl'
import { useMap } from '@/components/ui/map'
import roadsUrl from './campus-roads.json?url'

const SOURCE = 'campus-roads'
/** The basemap's first layer over its roads. The ground here lies over its roads and dashed paths, and under its names. */
const OVER_ROADS = 'building'

interface Tones {
  grass: string
  woods: string
  garden: string
  bed: string
  water: string
  track: string
  plot: string
  gravel: string
  /** Roads and lots. */
  asphalt: string
  /** The line round roads and lots. */
  edge: string
  /** Concrete sidewalks and paved paths. */
  walk: string
  plaza: string
  /** The line round walks and plazas. */
  kerb: string
  /** A crosswalk's painted bars. */
  bar: string
}

/** Pale, as the rest of the map. */
const SIMPLE: { light: Tones; dark: Tones } = {
  light: {
    ...{ grass: '#e4eed9', woods: '#cfe0c3', garden: '#dbe8cc', bed: '#c5d9b2', water: '#b5d2de', track: '#e6dcc4' },
    ...{ plot: '#c9bfa8', gravel: '#e8dab9', asphalt: '#d6dbe0', edge: '#b8bfc7' },
    ...{ walk: '#fbf7ee', plaza: '#f1e8d8', kerb: '#c2b9a7', bar: '#ffffff' },
  },
  dark: {
    ...{ grass: '#24332c', woods: '#1b2923', garden: '#293b31', bed: '#32493b', water: '#1c3a4c', track: '#453f34' },
    ...{ plot: '#5a5547', gravel: '#4a4335', asphalt: '#39414b', edge: '#535d69' },
    ...{ walk: '#6a675f', plaza: '#57524a', kerb: '#837e73', bar: '#aeb6c4' },
  },
}
/** The colours of what the ground is made of. Its textures (`groundTextures.ts`) have the same ones in the middle. */
const REAL: { light: Tones; dark: Tones } = {
  light: {
    ...{ grass: '#b9cc94', woods: '#94ae78', garden: '#adc389', bed: '#93aa6c', water: '#86abb5', track: '#c9b48e' },
    ...{ plot: '#8f7a5c', gravel: '#cdb88e', asphalt: '#abaeb1', edge: '#8a8d91' },
    ...{ walk: '#e2ded4', plaza: '#d8cab6', kerb: '#a8a294', bar: '#f6f6f2' },
  },
  dark: {
    ...{ grass: '#33452b', woods: '#22321e', garden: '#3b4e31', bed: '#465a37', water: '#24434e', track: '#574b38' },
    ...{ plot: '#4d402f', gravel: '#5c513d', asphalt: '#36383c', edge: '#505358' },
    ...{ walk: '#77746c', plaza: '#655a4a', kerb: '#8f8b80', bar: '#b9b9b2' },
  },
}

const only = (...kinds: string[]): ExpressionSpecification => ['in', ['get', 'kind'], ['literal', kinds]]
const fades: ExpressionSpecification = ['interpolate', ['linear'], ['zoom'], 14.5, 0, 15, 1]

/** From the ground up. */
const layers = (tones: Tones): LayerSpecification[] => {
  const base = { source: SOURCE, minzoom: 14.5 }
  const fill = (id: string, colour: string | ExpressionSpecification, ...kinds: string[]): LayerSpecification => ({
    ...base,
    id,
    type: 'fill',
    filter: only(...kinds),
    paint: { 'fill-color': colour, 'fill-opacity': fades },
  })
  /** Goes under its fills, so it shows round them and not between two that meet. */
  const line = (id: string, colour: string, widths: [far: number, near: number], ...kinds: string[]) =>
    ({
      ...base,
      id,
      type: 'line',
      filter: only(...kinds),
      paint: {
        'line-color': colour,
        'line-opacity': fades,
        'line-width': ['interpolate', ['linear'], ['zoom'], 15, widths[0], 19, widths[1]],
      },
    }) satisfies LayerSpecification
  return [
    fill('campus-grass', tones.grass, 'grass'),
    fill('campus-woods', tones.woods, 'woods'),
    fill('campus-gardens', tones.garden, 'garden'),
    fill(
      'campus-garden-parts',
      ['match', ['get', 'kind'], 'bed', tones.bed, 'water', tones.water, tones.track],
      ...['bed', 'water', 'track'],
    ),
    fill('campus-gravel', tones.gravel, 'gravel'),
    line('campus-roads-case', tones.edge, [0.6, 2.5], 'road', 'parking'),
    fill('campus-roads-fill', tones.asphalt, 'road', 'parking'),
    line('campus-walks-kerb', tones.kerb, [0.4, 2.5], 'walk', 'plaza'),
    fill('campus-plazas', tones.plaza, 'plaza'),
    fill('campus-walks-fill', tones.walk, 'walk'),
    { ...fill('campus-garden-plots', tones.plot, 'plot'), minzoom: 17 },
    { ...fill('campus-crossings', tones.bar, 'crossing'), minzoom: 16.5 },
  ]
}

/**
 * The ground of campus: grass, woods, gardens, gravel, roads, lots, walks, plazas and crosswalks, at their real width.
 * It takes the place of the basemap's own roads and dashed paths, which are lines beside the real ones.
 */
export function CampusRoads({ dark, real }: { dark: boolean; real: boolean }) {
  const { map, isLoaded } = useMap()
  useEffect(() => {
    if (!map || !isLoaded || map.getSource(SOURCE)) return
    map.addSource(SOURCE, { type: 'geojson', data: roadsUrl, tolerance: 0 })
    const added = layers(SIMPLE[dark ? 'dark' : 'light'])
    const before = map.getLayer(OVER_ROADS) ? OVER_ROADS : undefined
    for (const layer of added) map.addLayer(layer, before)
    return () => {
      // The textures' layers draw the same shapes.
      for (const id of map.getLayersOrder()) if (map.getLayer(id)?.source === SOURCE) map.removeLayer(id)
      if (map.getSource(SOURCE)) map.removeSource(SOURCE)
    }
  }, [map, isLoaded, dark])
  // A change of look only paints: the shapes stay, so nothing blinks.
  useEffect(() => {
    if (!map || !isLoaded) return
    for (const layer of layers((real ? REAL : SIMPLE)[dark ? 'dark' : 'light'])) {
      if (!map.getLayer(layer.id)) continue
      if (layer.type === 'fill') map.setPaintProperty(layer.id, 'fill-color', layer.paint?.['fill-color'])
      if (layer.type === 'line') map.setPaintProperty(layer.id, 'line-color', layer.paint?.['line-color'])
    }
  }, [map, isLoaded, dark, real])
  // What the ground is made of goes over the flat colours, which stay and show further out. It loads with the look.
  useEffect(() => {
    if (!map || !isLoaded || !real) return
    const theme = dark ? 'dark' : 'light'
    let done = () => {}
    let left = false
    void import('./groundLayers').then(
      ({ addGroundTextures }) => {
        if (!left) done = addGroundTextures(map, SOURCE, REAL[theme], theme)
      },
      () => undefined,
    )
    return () => {
      left = true
      done()
    }
  }, [map, isLoaded, dark, real])
  return null
}

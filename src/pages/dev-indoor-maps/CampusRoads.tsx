import { useEffect } from 'react'
import type { ExpressionSpecification, LayerSpecification } from 'maplibre-gl'
import { useMap } from '@/components/ui/map'
import roadsUrl from './campus-roads.json?url'
import { groundTones, type GroundTones as Tones } from './groundTones'

const SOURCE = 'campus-roads'
/** The basemap's first layer over its roads. The ground here lies over its roads and dashed paths, and under its names. */
const OVER_ROADS = 'building'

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
    const added = layers(groundTones.simple[dark ? 'dark' : 'light'])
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
    for (const layer of layers(groundTones[real ? 'real' : 'simple'][dark ? 'dark' : 'light'])) {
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
        if (!left) done = addGroundTextures(map, SOURCE, groundTones.real[theme], theme)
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

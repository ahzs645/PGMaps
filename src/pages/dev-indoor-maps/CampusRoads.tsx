import { useEffect } from 'react'
import { useMap } from '@/components/ui/map'
import roadsUrl from './campus-roads.json?url'
import { groundLook } from './groundLook'
import { groundTones } from './groundTones'

const SOURCE = 'campus-roads'
/** The basemap's first layer over its roads. The ground here lies over its roads and dashed paths, and under its names. */
const OVER_ROADS = 'building'

/**
 * The ground of campus: grass, woods, gardens, gravel, roads, lots, walks, plazas and crosswalks, at their real width.
 * It takes the place of the basemap's own roads and dashed paths, which are lines beside the real ones.
 */
export function CampusRoads({ dark, real }: { dark: boolean; real: boolean }) {
  const { map, isLoaded } = useMap()
  useEffect(() => {
    if (!map || !isLoaded || map.getSource(SOURCE)) return
    map.addSource(SOURCE, { type: 'geojson', data: roadsUrl, tolerance: 0 })
    const added = groundLook(groundTones.simple[dark ? 'dark' : 'light'], SOURCE)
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
    for (const layer of groundLook(groundTones[real ? 'real' : 'simple'][dark ? 'dark' : 'light'], SOURCE)) {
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

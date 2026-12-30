/**
 * While *What's here?* is on, a click on the map reads the shown gallery layers there. The tool that
 * mounts it stands its own click actions aside while `identify.active` (as it does for a drawing).
 */
import { handoffLayerId } from '@/components/ui/map-raster-handoff'
import { galleryMapLayerId } from '@/lib/layerGallery/order'
import { useEffect } from 'react'
import type { MapMouseEvent } from 'maplibre-gl'
import { useMap } from '@/components/ui/map'
import type { GalleryIdentify } from './useGalleryIdentify'

export function GalleryIdentifyClicks({ identify, prefix }: { identify: GalleryIdentify; prefix: string }) {
  const { map, isLoaded } = useMap()
  const { active, identify: read } = identify
  useEffect(() => {
    if (!map || !isLoaded || !active) return
    const canvas = map.getCanvas()
    const cursor = canvas.style.cursor
    canvas.style.cursor = 'crosshair'
    const click = (event: MapMouseEvent) =>
      read([event.lngLat.lng, event.lngLat.lat], map.getZoom(), (id) => {
        const layer = handoffLayerId(galleryMapLayerId(prefix, id), 0)
        if (!map.getLayer(layer)) return null
        const { x, y } = event.point
        const hits = map.queryRenderedFeatures(
          [
            [x - 3, y - 3],
            [x + 3, y + 3],
          ],
          { layers: [layer] },
        )
        // A route can cross several vector tiles at the cursor. Keep one hit per source feature.
        return [
          ...new Map(hits.map((f) => [f.id ?? JSON.stringify(f.properties), { properties: f.properties }])).values(),
        ]
      })
    map.on('click', click)
    return () => {
      map.off('click', click)
      canvas.style.cursor = cursor
    }
  }, [map, isLoaded, active, read, prefix])
  return null
}

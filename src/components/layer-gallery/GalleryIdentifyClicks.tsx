/**
 * While *What's here?* is on, a click on the map reads the shown gallery layers there. The tool that
 * mounts it stands its own click actions aside while `identify.active` (as it does for a drawing).
 */
import { useEffect } from 'react'
import type { MapMouseEvent } from 'maplibre-gl'
import { useMap } from '@/components/ui/map'
import type { GalleryIdentify } from './useGalleryIdentify'

export function GalleryIdentifyClicks({ identify }: { identify: GalleryIdentify }) {
  const { map, isLoaded } = useMap()
  const { active, identify: read } = identify
  useEffect(() => {
    if (!map || !isLoaded || !active) return
    const canvas = map.getCanvas()
    const cursor = canvas.style.cursor
    canvas.style.cursor = 'crosshair'
    const click = (event: MapMouseEvent) => read([event.lngLat.lng, event.lngLat.lat], map.getZoom())
    map.on('click', click)
    return () => {
      map.off('click', click)
      canvas.style.cursor = cursor
    }
  }, [map, isLoaded, active, read])
  return null
}

import { useEffect } from 'react'
import { MapMarker, MarkerContent, useMap } from '@/components/ui/map'

/**
 * The weather chart's point on the map: while `picking`, the next click on the map sets it (the cursor shows a
 * crosshair and Escape stops picking); the point is marked while it is chosen.
 */
export function ForecastPointPicker({
  point,
  picking,
  onPoint,
  onCancel,
}: {
  point: [number, number] | null
  picking: boolean
  onPoint: (point: [number, number]) => void
  onCancel: () => void
}) {
  const { map, isLoaded } = useMap()
  useEffect(() => {
    if (!map || !isLoaded || !picking) return
    const canvas = map.getCanvas()
    canvas.style.cursor = 'crosshair'
    const click = (event: { lngLat: { lng: number; lat: number } }) => onPoint([event.lngLat.lng, event.lngLat.lat])
    const key = (event: KeyboardEvent) => {
      if (event.key === 'Escape') onCancel()
    }
    map.once('click', click)
    window.addEventListener('keydown', key)
    return () => {
      map.off('click', click)
      window.removeEventListener('keydown', key)
      canvas.style.cursor = ''
    }
  }, [isLoaded, map, onCancel, onPoint, picking])
  if (!point) return null
  return (
    <MapMarker longitude={point[0]} latitude={point[1]}>
      <MarkerContent>
        <div
          className="size-3.5 rounded-full border-2 border-white bg-sky-600 shadow-md"
          aria-label="Weather chart point"
          data-testid="forecast-point-marker"
        />
      </MarkerContent>
    </MapMarker>
  )
}

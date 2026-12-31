import { useEffect, useRef } from 'react'
import { pointBounds, type MapRef } from '@pgmaps/geo-toolkit/map'
import { useReducedMotion } from '@pgmaps/geo-toolkit/ui/motion'
import { SPEED, type WalkPlace, type Position } from './walk'

function frame(map: MapRef, lat: number, minutes: number) {
  const { clientWidth: w, clientHeight: h } = map.getContainer()
  const padding =
    w >= 768
      ? { left: 360, right: 48, top: 4, bottom: Math.min(h * 0.2, 112) }
      : w >= 480 && h <= 490
        ? { left: 294, right: 60, top: 60, bottom: 86 }
        : { left: 8, right: 8, top: Math.min(h * 0.2, 80), bottom: Math.min(h * 0.4, 216) }
  const span = Math.max(1, Math.min(w - padding.left - padding.right, (h - padding.top - padding.bottom) * 1.02))
  const meters = Math.max(450, (minutes * SPEED * 1000) / 30)
  const zoom = Math.log2((40075017 * Math.cos((lat * Math.PI) / 180) * span) / (512 * meters))
  return { padding, zoom: Math.min(17, zoom) }
}

export function useWalkCamera(
  map: MapRef | null,
  center: Position,
  tilted: boolean,
  limit: number | null,
  selected: WalkPlace | undefined,
  route: Position[],
  focus: number,
  preview: number | null,
) {
  const reduce = useReducedMotion()
  const dragZoom = useRef<number | null>(null)
  useEffect(() => {
    if (!map) return
    function reframe(duration: number) {
      if (!map) return
      const { padding, zoom } = frame(map, center[1], limit ?? 15)
      const camera = { duration: reduce ? 0 : duration, padding, pitch: tilted ? 40 : 0, bearing: tilted ? -16 : 0 }
      if (selected) {
        // The camera already carries the panel insets. Fit the route in
        // the remaining space and reserve just enough room for its pins.
        map.setPadding(padding)
        const bounds = pointBounds([...route, center, [selected.lon, selected.lat]], { minSpan: 0.001, pad: 0.1 })
        const room = Math.min(
          72,
          Math.max(0, (map.getContainer().clientHeight - padding.top - padding.bottom - 50) / 2),
        )
        if (bounds) map.fitBounds(bounds, { ...camera, linear: true, maxZoom: 16, padding: room })
      } else map.easeTo({ ...camera, center, zoom })
    }
    dragZoom.current = null
    const resize = () => reframe(0)
    reframe(map.getPadding().left ? 400 : 0)
    map.on('resize', resize)
    return () => {
      map.off('resize', resize)
    }
  }, [map, reduce, tilted, center, limit, selected, route, focus])

  // Follow long drags out without moving the origin under the pointer.
  // A cancelled gesture restores the previous zoom, including manual zooms.
  useEffect(() => {
    if (!map || reduce) return
    if (preview === null) {
      if (dragZoom.current !== null) map.easeTo({ zoom: dragZoom.current, around: center, duration: 0 })
      dragZoom.current = null
      return
    }
    dragZoom.current ??= map.getZoom()
    const zoom = Math.min(dragZoom.current, frame(map, center[1], preview).zoom + 0.65)
    if (Math.abs(zoom - map.getZoom()) > 0.02) map.easeTo({ zoom, around: center, duration: 0 })
  }, [map, preview, center, reduce])
}

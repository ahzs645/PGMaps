import type { Map as MapLibre } from 'maplibre-gl'
import { clamp } from './model'

// Wheel notches accumulate against the destination while MapLibre eases
// toward it. Trackpad and pinch deltas already arrive as a smooth sequence.
export function wheelNavigation(map: MapLibre, maxZoom: (lng: number, lat: number) => number) {
  const canvas = map.getCanvas()
  let pending: number | undefined
  const clear = () => {
    pending = undefined
  }
  const wheel = (event: WheelEvent) => {
    if (event.defaultPrevented || event.deltaY === 0) return
    event.preventDefault()
    const bounds = canvas.getBoundingClientRect()
    const unit =
      event.deltaMode === WheelEvent.DOM_DELTA_LINE
        ? 16
        : event.deltaMode === WheelEvent.DOM_DELTA_PAGE
          ? bounds.height
          : 1
    const discrete =
      !event.ctrlKey &&
      (event.deltaMode !== 0 || (Number.isInteger(event.deltaY) && Math.abs(event.deltaY) >= 40 && event.deltaX === 0))
    const animate = discrete && !matchMedia('(prefers-reduced-motion: reduce)').matches
    const rate = event.ctrlKey ? 0.011 : 0.0024
    const base = animate && pending !== undefined ? pending : map.getZoom()
    const around = map.unproject([event.clientX - bounds.left, event.clientY - bounds.top])
    // Clamp about the pointer before MapLibre computes the new centre.
    const zoom = clamp(
      base - (event.deltaY * unit * rate) / Math.LN2,
      map.getMinZoom(),
      maxZoom(around.lng, around.lat),
    )
    // Six time constants (68 ms each) cover 99.75% of the reference glide.
    map.zoomTo(zoom, { around, duration: animate ? 408 : 0, easing: (t) => Math.expm1(-6 * t) / Math.expm1(-6) })
    pending = animate && map.isZooming() ? zoom : undefined
  }
  canvas.addEventListener('wheel', wheel, { passive: false })
  map.on('moveend', clear)
  return () => {
    canvas.removeEventListener('wheel', wheel)
    map.off('moveend', clear)
  }
}

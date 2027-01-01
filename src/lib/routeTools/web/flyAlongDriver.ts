/**
 * Plays a fly-along plan (`../flyAlong.ts`) on a MapLibre map: one `jumpTo` a frame, so the camera
 * moves and nothing else does (no source, layer or style is touched; the page's view-window layers
 * read as they would for any camera move). A press, a wheel turn or a key on the map stops it.
 * A static plan (reduced motion) fits the route once. Browser-only.
 */
import type * as MapLibreGL from 'maplibre-gl'
import type { CameraPose, FlyAlongFrame, FlyAlongPlan } from '../flyAlong'

export interface FlyAlongHandlers {
  /** Each frame's position along the route, for a chart's cursor. */
  onFrame?: (frame: FlyAlongFrame) => void
  /** Called once, when the flight ends or is stopped (`stopped` true when the person stopped it). */
  onEnd?: (stopped: boolean) => void
  padding?: number
}

/** Starts the flight and returns a function that stops it. */
export function playFlyAlong(map: MapLibreGL.Map, plan: FlyAlongPlan, handlers: FlyAlongHandlers = {}): () => void {
  map.stop()
  if (plan.static) {
    const [west, south, east, north] = plan.overview.bounds
    map.fitBounds(
      [
        [west, south],
        [east, north],
      ],
      { padding: handlers.padding ?? 60, duration: 0, maxZoom: 15 },
    )
    let done = false
    queueMicrotask(() => {
      if (!done) handlers.onEnd?.(false)
      done = true
    })
    return () => {
      done = true
    }
  }
  const canvas = map.getCanvasContainer()
  let ended = false
  let request = 0
  const stop = () => end(true)
  const cleanup = () => {
    cancelAnimationFrame(request)
    canvas.removeEventListener('pointerdown', stop)
    canvas.removeEventListener('wheel', stop)
    canvas.removeEventListener('keydown', stop)
  }
  const end = (stopped: boolean) => {
    if (ended) return
    ended = true
    cleanup()
    handlers.onEnd?.(stopped)
  }
  const from: CameraPose = {
    center: map.getCenter().toArray() as [number, number],
    bearing: map.getBearing(),
    pitch: map.getPitch(),
    zoom: map.getZoom(),
  }
  let elapsed = 0
  let previous = performance.now()
  const tick = (now: number) => {
    // A background tab's gap pauses the flight instead of skipping ahead.
    elapsed += Math.min(0.25, Math.max(0, (now - previous) / 1000))
    previous = now
    const frame = plan.poseAt(elapsed, from)
    map.jumpTo({ center: frame.center, bearing: frame.bearing, pitch: frame.pitch, zoom: frame.zoom })
    handlers.onFrame?.(frame)
    if (frame.done) end(false)
    else request = requestAnimationFrame(tick)
  }
  request = requestAnimationFrame(tick)
  canvas.addEventListener('pointerdown', stop)
  canvas.addEventListener('wheel', stop, { passive: true })
  canvas.addEventListener('keydown', stop)
  return stop
}

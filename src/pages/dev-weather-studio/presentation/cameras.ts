import { flightTransition } from '../storm/projection'
import type { StormCamera } from '../storm/types'
import type { PresentationOptions } from './types'

export type Bookmark = { caption?: string } & (
  | { mode: 'storm'; camera: StormCamera }
  | { mode: 'map'; camera: { center: [number, number]; zoom: number; pitch: number; bearing: number; roll: number } }
)

export function bookmark({ mode, map, stormCameraRef }: PresentationOptions): Bookmark | null {
  if (mode === 'storm') {
    const camera = stormCameraRef?.current?.getCamera()
    if (!camera) return null
    const copy = { ...camera }
    if (camera.flight) copy.flight = [...camera.flight]
    return { mode, camera: copy }
  }
  if (!map) return null
  return {
    mode,
    camera: {
      center: map.getCenter().toArray(),
      zoom: map.getZoom(),
      pitch: map.getPitch(),
      bearing: map.getBearing(),
      roll: map.getRoll(),
    },
  }
}

export function describe(view: Bookmark) {
  if (view.mode === 'map') {
    const [lng, lat] = view.camera.center
    return lat.toFixed(2) + '°, ' + lng.toFixed(2) + '° · z' + view.camera.zoom.toFixed(1)
  }
  const { yaw, pitch, zoom } = view.camera
  return (
    (view.camera.flight ? 'Flight · ' : 'Bearing ') +
    yaw.toFixed(0) +
    '° · ' +
    pitch.toFixed(0) +
    '° tilt · ' +
    zoom.toFixed(1) +
    '×'
  )
}

export function between(start: StormCamera, end: StormCamera, t: number): StormCamera {
  const delta = ((end.yaw - start.yaw + 540) % 360) - 180
  const blend = (a: number, b: number) => a + (b - a) * t
  return {
    ...flightTransition(start, end, t),
    yaw: ((start.yaw + t * delta + 540) % 360) - 180,
    pitch: blend(start.pitch, end.pitch),
    zoom: blend(start.zoom, end.zoom),
    panX: blend(start.panX, end.panX),
    panY: blend(start.panY, end.panY),
  }
}

// Take a snapshot of the stops at play time. A manual pan, touch, wheel or
// keyboard navigation always takes control back from the tour.
export function tour(
  scene: PresentationOptions,
  stops: Bookmark[],
  seconds: number,
  finished: () => void,
  onView?: (index: number) => void,
) {
  const map = scene.mode === 'map' ? scene.map : null
  const storm = scene.stormCameraRef?.current
  const canvas = map?.getCanvas() ?? scene.stormCanvasRef.current
  const reduced = window.matchMedia('(prefers-reduced-motion: reduce)').matches
  const interval = seconds * 1000
  const duration = reduced ? 0 : stops.length === 1 ? 600 : Math.min(2600, interval * 0.6)
  const gestures = ['pointerdown', 'wheel', 'keydown']
  let frame = 0
  let timer = 0
  let index = 0
  let since = 0
  let nearestPose: StormCamera | undefined
  function release() {
    window.clearTimeout(timer)
    cancelAnimationFrame(frame)
    gestures.forEach((name) => canvas?.removeEventListener(name, interrupt, true))
    map?.off('moveend', arrived)
  }
  function cancel() {
    release()
    map?.stop()
    // An in-between orbit/flight eye is only meaningful during animation.
    // Restore a complete pose before the same gesture reaches navigation.
    if (nearestPose) storm?.setCamera(nearestPose)
    nearestPose = undefined
  }
  function interrupt() {
    cancel()
    finished()
  }
  // An encoder or slow GPU may delay the last animation frame. Only begin
  // the hold after the camera has actually reached its destination.
  function arrived() {
    const hold = stops.length > 1 ? Math.max(0, interval - (performance.now() - since)) : 0
    timer = window.setTimeout(advance, hold)
  }
  function advance() {
    const stop = stops[index++]
    if (!stop || stop.mode !== scene.mode) {
      release()
      finished()
      return
    }
    onView?.(index - 1)
    since = performance.now()
    if (stop.mode === 'map' && map) {
      map.stop()
      map.once('moveend', arrived)
      map.easeTo({ ...stop.camera, duration })
    } else if (stop.mode === 'storm' && storm) {
      const from = { ...storm.getCamera() }
      const switchingMode = !!from.flight !== !!stop.camera.flight
      const start = since
      const update = (now: number) => {
        const t = duration ? Math.max(0, (now - start) / duration) : 1
        if (t >= 1) {
          nearestPose = undefined
          storm.setCamera(stop.camera)
          arrived()
          return
        }
        if (switchingMode) nearestPose = t < 0.5 ? from : stop.camera
        storm.setCamera(between(from, stop.camera, t * t * (3 - 2 * t)))
        frame = requestAnimationFrame(update)
      }
      update(start)
    } else {
      interrupt()
      return
    }
  }
  gestures.forEach((name) => canvas?.addEventListener(name, interrupt, true))
  advance()
  return cancel
}

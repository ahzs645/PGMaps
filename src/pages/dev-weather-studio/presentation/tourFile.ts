import type { Bookmark } from './cameras'
import type { StormCamera } from '../storm/types'

const format = 'pgmaps-weather-tour-v1'

export function encodeTour(stops: Bookmark[], seconds: number) {
  return JSON.stringify({ format, seconds, stops }, null, 2)
}

function invalid(): never {
  throw new Error('Choose a camera tour JSON file saved from Weather Studio.')
}

function object(value: unknown) {
  if (!value || typeof value !== 'object' || Array.isArray(value)) invalid()
  return value as Record<string, unknown>
}

function numberIn(value: unknown, min: number, max: number) {
  if (typeof value !== 'number' || !Number.isFinite(value) || value < min || value > max) invalid()
  return value
}

// Only pass explicit camera coordinates to MapLibre. Untrusted JSON must
// never supply animation options or overrides to easeTo.
function readStop(input: unknown, mode: Bookmark['mode']): Bookmark {
  const view = object(input)
  if (view.mode !== 'map' && view.mode !== 'storm') invalid()
  if (view.mode !== mode) {
    throw new Error('Switch to ' + (view.mode === 'map' ? 'Weather map' : '3D storm') + ' to load this tour.')
  }
  const caption = view.caption ?? ''
  if (typeof caption !== 'string' || caption.length > 80) invalid()
  const c = object(view.camera)
  if (mode === 'map') {
    if (!Array.isArray(c.center) || c.center.length !== 2) invalid()
    const longitude = c.center[0]
    if (typeof longitude !== 'number' || !Number.isFinite(longitude)) invalid()
    // World copies may put a map centre outside the canonical longitude range.
    const lng = Math.abs(longitude) <= 180 ? longitude : (((longitude % 360) + 540) % 360) - 180
    return {
      mode,
      ...(caption && { caption }),
      camera: {
        center: [lng, numberIn(c.center[1], -90, 90)],
        zoom: numberIn(c.zoom, 0, 24),
        pitch: numberIn(c.pitch, 0, 85),
        bearing: numberIn(c.bearing, -360, 360),
        roll: numberIn(c.roll, -360, 360),
      },
    }
  }
  const camera: StormCamera = {
    yaw: numberIn(c.yaw, -180, 180),
    pitch: numberIn(c.pitch, c.flight ? -85 : 2, 90),
    zoom: numberIn(c.zoom, 0.5, 6),
    panX: numberIn(c.panX, -3, 3),
    panY: numberIn(c.panY, -3, 3),
  }
  if (c.flight !== undefined) {
    const p = c.flight
    if (!Array.isArray(p) || p.length !== 3) invalid()
    camera.flight = [numberIn(p[0], 0, 1), numberIn(p[1], 0, 1), numberIn(p[2], 0, 1)]
    if (c.flightMix !== undefined) camera.flightMix = numberIn(c.flightMix, 0, 1)
  }
  return { mode, ...(caption && { caption }), camera }
}

export function decodeTour(text: string, mode: Bookmark['mode']) {
  let parsed: unknown
  try {
    parsed = JSON.parse(text)
  } catch {
    invalid()
  }
  const source = object(parsed)
  if (source.format !== format || !Array.isArray(source.stops) || !source.stops.length) invalid()
  const seconds = numberIn(source.seconds, 2, 12)
  const stops = source.stops.map((view) => readStop(view, mode))
  return { seconds, stops }
}

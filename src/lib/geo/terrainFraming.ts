/**
 * Where to put a tilted map camera so a line on 3D terrain fills the part of the map a person can
 * see. `fitBounds` frames a flat box: over exaggerated terrain the top of a run sits hundreds of
 * metres above the plane it assumes and lands off screen, and it knows nothing of a sheet or card
 * lying over the map. This projects the line's own points, heights included, through MapLibre's
 * camera model and moves the camera until they fit.
 *
 * DOM-free: the map, its size and what covers it are passed in (`useTerrainFraming` does that).
 */

/** Longitude, latitude, height in metres. */
export type GroundPoint = readonly [number, number, number]

export interface TerrainCamera {
  center: [number, number]
  zoom: number
  bearing: number
  pitch: number
}

export interface ScreenInsets {
  top: number
  right: number
  bottom: number
  left: number
}

export interface FramingView {
  width: number
  height: number
  /** MapLibre's own padding, which moves the point the camera turns about. */
  padding?: ScreenInsets
  /** What the line must stay clear of, from the canvas edges. */
  insets: ScreenInsets
  /** Times the heights are drawn; 0 for a flat map. */
  exaggeration: number
  minZoom: number
  maxZoom: number
  /** Height drawn at a place, exaggeration included, or null where none has loaded. */
  groundHeight?: (longitude: number, latitude: number) => number | null
}

const EARTH_RADIUS = 6371008.8
const EARTH_CIRCUMFERENCE = 2 * Math.PI * EARTH_RADIUS
const TILE = 512
const RAD = Math.PI / 180
/** MapLibre's default vertical field of view. */
const HALF_FOV = (36.87 / 2) * RAD
const MAX_STEPS = 60

const mercatorX = (longitude: number) => (longitude + 180) / 360
const mercatorY = (latitude: number) => (1 - Math.asinh(Math.tan(latitude * RAD)) / Math.PI) / 2
const longitudeOf = (x: number) => x * 360 - 180
const latitudeOf = (y: number) => Math.atan(Math.sinh(Math.PI * (1 - 2 * y))) / RAD

export function groundMetres(a: GroundPoint, b: GroundPoint): number {
  const across = (b[0] - a[0]) * RAD * Math.cos(((a[1] + b[1]) / 2) * RAD)
  return Math.hypot(across, (b[1] - a[1]) * RAD) * EARTH_RADIUS
}

export function bearingBetween(a: GroundPoint, b: GroundPoint): number {
  const turn = (b[0] - a[0]) * RAD
  const y = Math.sin(turn) * Math.cos(b[1] * RAD)
  const x = Math.cos(a[1] * RAD) * Math.sin(b[1] * RAD) - Math.sin(a[1] * RAD) * Math.cos(b[1] * RAD) * Math.cos(turn)
  return (Math.atan2(y, x) / RAD + 360) % 360
}

/** How much steeper than the slope itself the camera tilts, and the most it tilts. */
export const PITCH_PER_SLOPE_DEGREE = 2.5
export const MAX_FRAMING_PITCH = 60
/** The least it tilts on ground that slopes at all (3 degrees), so a gentle run is seen from below too and not from above. */
export const LEAST_FRAMING_PITCH = 48
const SLOPES_AT = 3

/**
 * Look straight up the slope: from the lowest point to the highest, so uphill is the top of the
 * screen, tilted more the steeper the ground and never by much less than `LEAST_FRAMING_PITCH`. A
 * level line keeps the map's own direction (`bearing` null) and is seen from above.
 */
export function uphillView(points: readonly GroundPoint[]): { bearing: number | null; pitch: number } {
  if (points.length < 2) return { bearing: null, pitch: 0 }
  const low = points.reduce((a, b) => (b[2] < a[2] ? b : a))
  const high = points.reduce((a, b) => (b[2] > a[2] ? b : a))
  const run = groundMetres(low, high)
  const rise = high[2] - low[2]
  if (run < 1 || rise <= 0) return { bearing: null, pitch: 0 }
  const slope = Math.atan(rise / run) / RAD
  const least = LEAST_FRAMING_PITCH * Math.min(1, slope / SLOPES_AT)
  const pitch = Math.min(Math.max(slope * PITCH_PER_SLOPE_DEGREE, least), MAX_FRAMING_PITCH)
  return { bearing: bearingBetween(low, high), pitch }
}

/** A function from a ground point to its place on screen for one camera; `depth` ≤ 0 is behind it. */
export function screenProjector(
  camera: TerrainCamera,
  view: Pick<FramingView, 'width' | 'height' | 'padding' | 'exaggeration'>,
  centreHeight: number,
) {
  const world = TILE * 2 ** camera.zoom
  const perMetre = world / (EARTH_CIRCUMFERENCE * Math.cos(camera.center[1] * RAD))
  const distance = view.height / 2 / Math.tan(HALF_FOV)
  const cosB = Math.cos(camera.bearing * RAD)
  const sinB = Math.sin(camera.bearing * RAD)
  const cosP = Math.cos(camera.pitch * RAD)
  const sinP = Math.sin(camera.pitch * RAD)
  const cx = mercatorX(camera.center[0])
  const cy = mercatorY(camera.center[1])
  const { top = 0, right = 0, bottom = 0, left = 0 } = view.padding ?? {}
  const originX = (left + view.width - right) / 2
  const originY = (top + view.height - bottom) / 2
  return (point: GroundPoint) => {
    const east = (mercatorX(point[0]) - cx) * world
    const south = (mercatorY(point[1]) - cy) * world
    const up = (point[2] * view.exaggeration - centreHeight) * perMetre
    const across = east * cosB + south * sinB
    const ahead = east * sinB - south * cosB
    const depth = distance + ahead * sinP - up * cosP
    const scale = distance / depth
    return { x: originX + across * scale, y: originY - (ahead * cosP + up * sinP) * scale, depth: depth / distance }
  }
}

/** The height a line suggests for a place beside it: its points' heights, the near ones counting most. */
export function heightNear(points: readonly GroundPoint[], longitude: number, latitude: number): number {
  let total = 0
  let weights = 0
  for (const point of points) {
    const weight = 1 / (groundMetres([longitude, latitude, 0], point) ** 2 + 25)
    total += point[2] * weight
    weights += weight
  }
  return total / weights
}

/** The camera that fits `points` into the clear part of the map, seen from `bearing` and `pitch`. */
export function frameOnTerrain(
  points: readonly GroundPoint[],
  direction: { bearing: number; pitch: number },
  view: FramingView,
): TerrainCamera | null {
  if (!points.length || view.width <= 0 || view.height <= 0) return null
  const { insets } = view
  const clearWidth = Math.max(1, view.width - insets.left - insets.right)
  const clearHeight = Math.max(1, view.height - insets.top - insets.bottom)
  const wantedX = insets.left + clearWidth / 2
  const wantedY = insets.top + clearHeight / 2

  const xs = points.map((p) => mercatorX(p[0]))
  const ys = points.map((p) => mercatorY(p[1]))
  const west = Math.min(...xs)
  const east = Math.max(...xs)
  const north = Math.min(...ys)
  const south = Math.max(...ys)
  const clamp = (zoom: number) => Math.max(view.minZoom, Math.min(view.maxZoom, zoom))
  const span = Math.max(east - west, south - north, 1e-9)

  let x = (west + east) / 2
  let y = (north + south) / 2
  let zoom = clamp(Math.log2(Math.min(clearWidth, clearHeight) / (span * TILE)))
  const cosB = Math.cos(direction.bearing * RAD)
  const sinB = Math.sin(direction.bearing * RAD)
  const cosP = Math.cos(direction.pitch * RAD)

  // Stepping ahead up a slope also lifts the camera, which moves the line down the screen as well.
  const low = points.reduce((a, b) => (b[2] < a[2] ? b : a))
  const high = points.reduce((a, b) => (b[2] > a[2] ? b : a))
  const climb =
    (((high[2] - low[2]) * view.exaggeration) / Math.max(groundMetres(low, high), 1)) *
    Math.cos((bearingBetween(low, high) - direction.bearing) * RAD)
  const screenPerStep = Math.max(cosP, 0.3) + Math.max(0, climb) * Math.sin(direction.pitch * RAD)

  const heightAt = (longitude: number, latitude: number) => {
    if (!view.exaggeration) return 0
    const drawn = view.groundHeight?.(longitude, latitude)
    if (drawn != null) return drawn
    return heightNear(points, longitude, latitude) * view.exaggeration
  }

  for (let step = 0; step < MAX_STEPS; step++) {
    const center: [number, number] = [longitudeOf(x), latitudeOf(y)]
    const project = screenProjector({ center, zoom, ...direction }, view, heightAt(...center))
    const placed = points.map(project)
    // Part of the line is beside or behind the camera: step back before measuring it.
    if (placed.some((p) => p.depth < 0.15)) {
      if (zoom <= view.minZoom) break
      zoom = clamp(zoom - 0.5)
      continue
    }
    const left = Math.min(...placed.map((p) => p.x))
    const right = Math.max(...placed.map((p) => p.x))
    const top = Math.min(...placed.map((p) => p.y))
    const bottom = Math.max(...placed.map((p) => p.y))
    const wanted = Math.log2(Math.min(clearWidth / Math.max(right - left, 1), clearHeight / Math.max(bottom - top, 1)))
    const nextZoom = clamp(zoom + wanted * 0.8)
    const shiftX = wantedX - (left + right) / 2
    const shiftY = wantedY - (top + bottom) / 2
    if (Math.abs(nextZoom - zoom) < 0.002 && Math.abs(shiftX) < 0.5 && Math.abs(shiftY) < 0.5) break
    // Move the ground under the camera by what the line is off; a tilted map shortens the way ahead.
    const world = TILE * 2 ** zoom
    const across = (-shiftX * 0.8) / world
    const ahead = (shiftY * 0.8) / screenPerStep / world
    x += across * cosB + ahead * sinB
    y += across * sinB - ahead * cosB
    zoom = nextZoom
  }
  return { center: [longitudeOf(x), latitudeOf(y)], zoom, ...direction }
}

/** Half a second for a nearby choice, longer when the map has to turn or travel far. */
export function framingDuration(from: TerrainCamera, to: TerrainCamera, width: number): number {
  const turn = Math.abs(((to.bearing - from.bearing + 540) % 360) - 180)
  const world = TILE * 2 ** Math.min(from.zoom, to.zoom)
  const travel =
    Math.hypot(
      mercatorX(to.center[0]) - mercatorX(from.center[0]),
      mercatorY(to.center[1]) - mercatorY(from.center[1]),
    ) * world
  const effort =
    turn / 180 + Math.min(1, travel / Math.max(1, width * 2)) + Math.min(1, Math.abs(to.zoom - from.zoom) / 4)
  return Math.round(500 + Math.min(1, effort) * 500)
}

/** Whether two cameras show the same view to within a pixel or so; `slack` times that for a looser answer. */
export function sameCamera(a: TerrainCamera, b: TerrainCamera, slack = 1): boolean {
  const world = TILE * 2 ** a.zoom
  const off =
    Math.hypot(mercatorX(a.center[0]) - mercatorX(b.center[0]), mercatorY(a.center[1]) - mercatorY(b.center[1])) * world
  const turn = Math.abs(((a.bearing - b.bearing + 540) % 360) - 180)
  return (
    off < 2 * slack &&
    Math.abs(a.zoom - b.zoom) < 0.01 * slack &&
    turn < 0.5 * slack &&
    Math.abs(a.pitch - b.pitch) < 0.5 * slack
  )
}

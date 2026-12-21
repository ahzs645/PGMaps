import {
  EARTH_CIRCUMFERENCE_METERS,
  EARTH_RADIUS_METERS,
  lngLatToMercator,
  mercatorToLngLat,
  type Bounds,
  type ElevationSource,
} from '@/lib/forestry/terrain/terrain'
import {
  earthCurvatureDropMeters,
  testSightline,
  bearingDegrees,
  type GeoPoint,
  type GroundPoint,
  type SightlineResult,
} from '@/pages/dev-forestry/visibility'
export type { GeoPoint } from '@/pages/dev-forestry/visibility'

export type ViewshedSettings = {
  observer: GeoPoint
  radiusMeters: number
  heightA: number
  heightB: number
  targetOffsetMeters?: number
  fieldOfView?: { bearing: number; width: number }
}
export const HORIZON_DIRECTIONS = 720
export const VIEWSHED_SIZE = 192
export const VIEWSHED_COLORS = {
  visible: '#e11d48',
  both: '#059669',
  aOnly: '#0284c7',
  bOnly: '#f59e0b',
  hidden: '#64748b',
  unknown: '#a855f7',
}
/**
 * Rays are sampled at half the DEM cell size, so every one-cell wall or ridge is sampled at three quarters or more of
 * its interpolated height (the former fixed 15 m spacing could step over a 1–10 m cell entirely). The per-ray sample
 * budget bounds the work; a ray too long to be sampled that finely is never reported as visible.
 */
export const MAX_SIGHTLINE_STEPS = 4096
export function sightlineSampling(sourceResolutionMeters: number, radiusMeters: number) {
  if (!Number.isFinite(sourceResolutionMeters) || sourceResolutionMeters <= 0)
    throw new Error('Terrain resolution must be a positive number of metres.')
  const stepMeters = sourceResolutionMeters / 2
  return { stepMeters, sampledRangeMeters: Math.min(radiusMeters, stepMeters * MAX_SIGHTLINE_STEPS) }
}
export type ViewshedResult = {
  settings: ViewshedSettings
  bounds: Bounds
  size: number
  /** 0 outside, 1 hidden, 2 A only, 3 B only, 4 both, 5 unknown. */
  cells: Uint8Array
  counts: { total: number; visibleA: number; visibleB: number; unknown: number }
  groundMeters: number
  horizonA: Float32Array
  horizonB: Float32Array
  horizonUnknown: Uint8Array
  sourceResolutionMeters: number
  /** Distance to which rays are sampled at half the DEM cell size; beyond it visible verdicts become unknown. */
  sampledRangeMeters: number
  missingTileCount: number
}

/** Square Mercator image footprint, sampled at pixel centres and draped by MapLibre. */
export function viewshedBounds({ observer, radiusMeters }: ViewshedSettings): Bounds {
  if (
    !Number.isFinite(observer.lng) ||
    !Number.isFinite(observer.lat) ||
    Math.abs(observer.lat) > 80 ||
    Math.abs(observer.lng) > 180
  ) {
    throw new Error('Choose a valid location between 80°S and 80°N.')
  }
  if (!Number.isFinite(radiusMeters) || radiusMeters < 100 || radiusMeters > 25000) {
    throw new Error('Choose a radius between 100 m and 25 km.')
  }
  const [x, y] = lngLatToMercator(observer.lng, observer.lat)
  const delta = radiusMeters / (EARTH_CIRCUMFERENCE_METERS * Math.cos((observer.lat * Math.PI) / 180))
  if (x - delta <= 0 || x + delta >= 1) throw new Error('Move the observer away from the date line.')
  const [west, south] = mercatorToLngLat(x - delta, y + delta)
  const [east, north] = mercatorToLngLat(x + delta, y - delta)
  return [west, south, east, north]
}

export function destination(observer: GeoPoint, bearing: number, distance: number): GeoPoint {
  const r = Math.PI / 180
  const lat = observer.lat * r,
    lng = observer.lng * r,
    angle = distance / 6371008.8,
    b = bearing * r
  const phi = Math.asin(Math.sin(lat) * Math.cos(angle) + Math.cos(lat) * Math.sin(angle) * Math.cos(b))
  const lambda =
    lng + Math.atan2(Math.sin(b) * Math.sin(angle) * Math.cos(lat), Math.cos(angle) - Math.sin(lat) * Math.sin(phi))
  return { lng: lambda / r, lat: phi / r }
}

/** The skyline's sample distances, the same on every bearing. */
function skylineRings(radiusMeters: number, steps: number) {
  return Array.from({ length: steps }, (_, j) => {
    const distance = (radiusMeters * (j + 1)) / steps,
      angle = distance / EARTH_RADIUS_METERS
    return { distance, sin: Math.sin(angle), cos: Math.cos(angle), drop: earthCurvatureDropMeters(distance) }
  })
}

export function computeViewshed(
  source: ElevationSource,
  settings: ViewshedSettings,
  sourceResolutionMeters: number,
  size = VIEWSHED_SIZE,
  includeHorizon = true,
  footprint?: { bounds: Bounds; skipVisible?: Uint8Array },
): ViewshedResult {
  if (![settings.heightA, settings.heightB].every((h) => Number.isFinite(h) && h >= 0 && h <= 100))
    throw new Error('Observer heights must be between 0 and 100 m.')
  if (
    settings.targetOffsetMeters !== undefined &&
    (!Number.isFinite(settings.targetOffsetMeters) ||
      settings.targetOffsetMeters < 0 ||
      settings.targetOffsetMeters > 1000)
  )
    throw Error('Target height must be between 0 and 1000 m.')
  if (
    settings.fieldOfView &&
    (!Number.isFinite(settings.fieldOfView.bearing) ||
      !Number.isFinite(settings.fieldOfView.width) ||
      settings.fieldOfView.width <= 0 ||
      settings.fieldOfView.width > 360)
  )
    throw Error('Field of view must be greater than 0° and at most 360°.')
  const bounds = footprint?.bounds ?? viewshedBounds(settings)
  const nw = lngLatToMercator(bounds[0], bounds[3]),
    se = lngLatToMercator(bounds[2], bounds[1])
  const groundMeters = source.elevationAt(settings.observer.lng, settings.observer.lat)
  const observer = { ...settings.observer, groundElevationMeters: groundMeters }
  const cells = new Uint8Array(size * size)
  const counts = { total: 0, visibleA: 0, visibleB: 0, unknown: 0 }
  const { stepMeters, sampledRangeMeters } = sightlineSampling(sourceResolutionMeters, settings.radiusMeters)
  const options = {
    targetOffsetMeters: settings.targetOffsetMeters ?? 0,
    stepMeters,
    maxSteps: MAX_SIGHTLINE_STEPS,
    maxDistanceMeters: settings.radiusMeters,
    refractionCoefficient: 0.13,
    clearanceMeters: 0,
  }
  const sightline = (target: GroundPoint, observerHeightMeters: number): SightlineResult => {
    const result = testSightline(source, observer, target, { ...options, observerHeightMeters })
    // Coarser samples can only miss an obstacle, so an occluded verdict stands but a clear one is unverified.
    return result.visible && result.distanceMeters > sampledRangeMeters
      ? { ...result, visible: false, status: 'unknown' }
      : result
  }
  for (let row = 0; row < size; row++)
    for (let col = 0; col < size; col++) {
      if (footprint?.skipVisible?.[row * size + col] === 4) continue
      const x = nw[0] + ((col + 0.5) / size) * (se[0] - nw[0])
      const y = nw[1] + ((row + 0.5) / size) * (se[1] - nw[1])
      const [lng, lat] = mercatorToLngLat(x, y)
      const target = { lng, lat, groundElevationMeters: source.elevationAt(lng, lat) }
      if (settings.fieldOfView) {
        const direction = bearingDegrees(settings.observer, target),
          difference = Math.abs(((((direction - settings.fieldOfView.bearing) % 360) + 540) % 360) - 180)
        if (difference > settings.fieldOfView.width / 2) continue
      }
      const low = sightline(target, Math.min(settings.heightA, settings.heightB))
      if (low.status === 'out-of-range') continue
      // Ground that does not block the lower eye cannot block the higher one, and both rays read the same samples, so
      // only a target hidden from the lower eye needs the second ray.
      const high =
        low.status !== 'occluded' || settings.heightA === settings.heightB
          ? low
          : sightline(target, Math.max(settings.heightA, settings.heightB))
      const [a, b] = settings.heightA <= settings.heightB ? [low, high] : [high, low]
      counts.total++
      if (a.visible) counts.visibleA++
      if (b.visible) counts.visibleB++
      const unknown = a.status === 'unknown' || b.status === 'unknown'
      if (unknown) counts.unknown++
      cells[row * size + col] = unknown ? 5 : a.visible && b.visible ? 4 : a.visible ? 2 : b.visible ? 3 : 1
    }
  const horizonA = new Float32Array(HORIZON_DIRECTIONS).fill(NaN)
  const horizonB = new Float32Array(HORIZON_DIRECTIONS).fill(NaN)
  const horizonUnknown = new Uint8Array(HORIZON_DIRECTIONS).fill(1)
  // A fixed, bounded skyline lets the time slider update instantly without re-fetching terrain.
  const steps = Math.min(MAX_SIGHTLINE_STEPS, Math.ceil(settings.radiusMeters / stepMeters))
  const rings = includeHorizon ? skylineRings(settings.radiusMeters, steps) : []
  const rad = Math.PI / 180
  const sinLat = Math.sin(settings.observer.lat * rad),
    cosLat = Math.cos(settings.observer.lat * rad)
  for (let i = 0; includeHorizon && i < HORIZON_DIRECTIONS; i++) {
    const bearing = ((i * 360) / HORIZON_DIRECTIONS) * rad
    const northing = cosLat * Math.cos(bearing),
      easting = cosLat * Math.sin(bearing)
    // The steepest rise per metre; its angle is taken once, at the end.
    let a = -Infinity,
      b = -Infinity
    let missing = !Number.isFinite(groundMeters) || sampledRangeMeters < settings.radiusMeters
    for (const { distance, sin, cos, drop } of rings) {
      // `destination`, with what does not change along the ray or between rays taken out of the loop.
      const sinPhi = sinLat * cos + northing * sin
      const lng = settings.observer.lng + Math.atan2(easting * sin, cos - sinLat * sinPhi) / rad
      const elevation = source.elevationAtMercator
        ? source.elevationAtMercator((lng + 180) / 360, 0.5 - Math.log((1 + sinPhi) / (1 - sinPhi)) / (4 * Math.PI))
        : source.elevationAt(lng, Math.asin(sinPhi) / rad)
      if (!Number.isFinite(elevation)) {
        missing = true
        continue
      }
      const rise = elevation - groundMeters - drop
      a = Math.max(a, (rise - settings.heightA) / distance)
      b = Math.max(b, (rise - settings.heightB) / distance)
    }
    horizonA[i] = Math.atan(a) / rad
    horizonB[i] = Math.atan(b) / rad
    horizonUnknown[i] = missing ? 1 : 0
  }
  return {
    settings,
    bounds,
    size,
    cells,
    counts,
    groundMeters,
    horizonA,
    horizonB,
    horizonUnknown,
    sourceResolutionMeters,
    sampledRangeMeters,
    missingTileCount: 0,
  }
}

/** Low-order solar ephemeris: geometric solar centre, true-north azimuth clockwise. */
export function solarPosition(date: Date, observer: GeoPoint): { azimuth: number; altitude: number } {
  const r = Math.PI / 180
  const days = date.getTime() / 86400000 - 10957.5 // Days from J2000, noon Jan 1 2000 UTC.
  const anomaly = r * (357.5291 + 0.98560028 * days)
  const centre = r * (1.9148 * Math.sin(anomaly) + 0.02 * Math.sin(2 * anomaly) + 0.0003 * Math.sin(3 * anomaly))
  const longitude = anomaly + centre + r * 102.9372 + Math.PI
  const obliquity = r * 23.4397
  const declination = Math.asin(Math.sin(longitude) * Math.sin(obliquity))
  const ascension = Math.atan2(Math.sin(longitude) * Math.cos(obliquity), Math.cos(longitude))
  const hour = r * (280.16 + 360.9856235 * days + observer.lng) - ascension
  const lat = observer.lat * r
  return {
    azimuth:
      (Math.atan2(Math.sin(hour), Math.cos(hour) * Math.sin(lat) - Math.tan(declination) * Math.cos(lat)) / r +
        180 +
        360) %
      360,
    altitude:
      Math.asin(Math.sin(lat) * Math.sin(declination) + Math.cos(lat) * Math.cos(declination) * Math.cos(hour)) / r,
  }
}

export function sunVisibility(result: ViewshedResult, sun: { azimuth: number; altitude: number }, height: 'A' | 'B') {
  if (sun.altitude < 0) return { status: 'below-horizon' as const, horizon: 0 }
  const index = Math.round((sun.azimuth / 360) * HORIZON_DIRECTIONS) % HORIZON_DIRECTIONS
  const horizon = (height === 'A' ? result.horizonA : result.horizonB)[index]
  if (!Number.isFinite(result.groundMeters) || !Number.isFinite(horizon)) return { status: 'unknown' as const, horizon }
  if (sun.altitude <= horizon) return { status: 'blocked' as const, horizon }
  return { status: result.horizonUnknown[index] ? ('unknown' as const) : ('clear' as const), horizon }
}

/** Resolve a wall-clock date/time with the zone's offset on that date, including DST. */
export function dateTimeInZone(date: string, minutes: number, timeZone: string): Date | null {
  const target = Date.parse(`${date}T00:00:00Z`) + minutes * 60000
  if (!Number.isFinite(target)) return null
  const formatter = new Intl.DateTimeFormat('en-CA', {
    timeZone,
    year: 'numeric',
    month: '2-digit',
    day: '2-digit',
    hour: '2-digit',
    minute: '2-digit',
    hourCycle: 'h23',
  })
  const wallTime = (timestamp: number) => {
    const parts = Object.fromEntries(formatter.formatToParts(new Date(timestamp)).map((p) => [p.type, p.value]))
    return Date.parse(`${parts.year}-${parts.month}-${parts.day}T${parts.hour}:${parts.minute}:00Z`)
  }
  let timestamp = target
  for (let i = 0; i < 3; i++) timestamp += target - wallTime(timestamp)
  return wallTime(timestamp) === target ? new Date(timestamp) : null
}

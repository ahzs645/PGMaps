// The eye-level camera's geometry lives in the toolkit (`@pgmaps/geo-toolkit/eye-level`). This path keeps the
// page's importers and their names unchanged; the road view's own haze and speeds stay here.
import { distanceAlongPath, lookAheadOnPath, pathFromCoordinates, placeAlongPath } from '@pgmaps/geo-toolkit/eye-level'
import type { PathVertex } from '@pgmaps/geo-toolkit/eye-level'
export {
  FIXED_LOOK_MIN_PITCH,
  HORIZON_MARGIN_DEGREES,
  MAX_WALK_METERS,
  NO_WALK,
  WALK_SPEEDS,
  bearingBetween,
  fixedLookRotation,
  horizonSafePitch,
  mapRollForPhoto,
  nearestStation,
  offsetPosition,
  pointAlongBearing,
  smoothAngle,
  viewRotation,
  walkStep,
  type FixedLook,
  type WalkOffset,
} from '@pgmaps/geo-toolkit/eye-level'
export type {
  LookAt as DriveLookAt,
  PathStation as DriveStation,
  PathVertex as RoadVertex,
} from '@pgmaps/geo-toolkit/eye-level'

export function roadPath(coordinates: ReadonlyArray<readonly [number, number]>): PathVertex[] {
  return pathFromCoordinates(coordinates, 'road')
}
/** Uses the actual road vertices. Analysis stations are NOT a substitute for the centreline. */
export const roadPlacement = placeAlongPath
/** How far along the road the point nearest to `point` lies, in metres (`distanceAlongPath`). */
export const distanceAlongRoad = distanceAlongPath
/** Look across a short window of the original road, without moving the eye off it. */
export const roadLookAhead = lookAheadOnPath

/** Preview travel speeds, not inferred posted road limits. */
export const DRIVE_SPEEDS_KMH = [5, 10, 20, 30, 40, 50, 60, 70, 80, 90, 100, 110, 120]

/**
 * Meteorological visibility for the road view's distance haze, metres: a clear
 * day in the BC interior. Only the picture uses it.
 */
export const HAZE_VISIBILITY_METERS = 60_000

/**
 * Air haze as rings draped on the ground around the eye, each faded by
 * Koschmieder's law: an object `d` away keeps `exp(-3.912 d / V)` of its
 * contrast, so the haze over it is `1 - exp(-3.912 d / V)`. Every ridge is then
 * hazed by its real distance from the eye, and a nearer layer of mountain stands
 * out from the one behind it, as in real air.
 *
 * MapLibre's own sky fog cannot do this at eye level: its fog depth uses a near
 * plane about 11.5 × the camera's elevation above sea level once the view is
 * pitched to the horizon, so at 700 m it begins about 8 km out and moves with
 * the transform's elevation residual.
 *
 * Rings are annuli, so each spot is covered once. Pure; the page drapes them.
 */
export function hazeRings(
  centre: { lng: number; lat: number },
  {
    visibilityMeters = HAZE_VISIBILITY_METERS,
    innerMeters = 400,
    outerMeters = 40_000,
    rings = 20,
    sides = 72,
    maxOpacity = 0.85,
  }: {
    visibilityMeters?: number
    innerMeters?: number
    outerMeters?: number
    rings?: number
    sides?: number
    maxOpacity?: number
  } = {},
): GeoJSON.FeatureCollection {
  const metresPerLat = 111_320,
    metresPerLng = 111_320 * Math.cos((centre.lat * Math.PI) / 180)
  const circle = (radius: number) => {
    const ring: Array<[number, number]> = []
    for (let i = 0; i <= sides; i += 1) {
      const angle = (2 * Math.PI * (i % sides)) / sides
      ring.push([
        centre.lng + (Math.sin(angle) * radius) / metresPerLng,
        centre.lat + (Math.cos(angle) * radius) / metresPerLat,
      ])
    }
    return ring
  }
  const ratio = Math.pow(outerMeters / innerMeters, 1 / rings)
  const features: GeoJSON.Feature[] = []
  for (let i = 0; i < rings; i += 1) {
    const inner = innerMeters * Math.pow(ratio, i),
      outer = inner * ratio
    const middle = Math.sqrt(inner * outer)
    const opacity = Math.min(maxOpacity, 1 - Math.exp((-3.912 * middle) / visibilityMeters))
    // The hole runs the other way round, as GeoJSON asks.
    features.push({
      type: 'Feature',
      properties: { opacity, innerMeters: inner, outerMeters: outer },
      geometry: { type: 'Polygon', coordinates: [circle(outer), circle(inner).reverse()] },
    })
  }
  // Past the last ring the haze holds at its last value, out to the horizon.
  const last = Math.min(maxOpacity, 1 - Math.exp((-3.912 * outerMeters) / visibilityMeters))
  features.push({
    type: 'Feature',
    properties: { opacity: last, innerMeters: outerMeters, outerMeters: outerMeters * 4 },
    geometry: { type: 'Polygon', coordinates: [circle(outerMeters * 4), circle(outerMeters).reverse()] },
  })
  return { type: 'FeatureCollection', features }
}

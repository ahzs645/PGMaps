/** Terrain-only geometry. Unknown terrain is NOT an unobstructed sightline. */
import {
  metersPerDegree,
  pointInPolygon,
  polygonAreaMeters,
  polygonBounds,
  polygonInteriorPoint,
  polygonParts,
  type GeoPoint,
  type PolygonGeometry,
} from '@pgmaps/geo-toolkit/calculations'
import type { CanopySource } from './canopy'
import { EARTH_RADIUS_METERS, lngLatToMercator, mercatorToLngLat, type ElevationSource } from './terrain'

export { metersPerDegree, pointInPolygon, polygonAreaMeters, polygonBounds, polygonInteriorPoint }
export type { GeoPoint, PolygonGeometry }
export type { BBox as Bounds } from '@pgmaps/geo-toolkit/calculations'

export type GroundPoint = GeoPoint & { groundElevationMeters: number }
export type SightlineOptions = {
  observerHeightMeters: number
  targetOffsetMeters: number
  stepMeters: number
  maxDistanceMeters: number
  refractionCoefficient: number
  clearanceMeters: number
  /** Upper bound on samples per ray (default 1200); longer rays are sampled more coarsely than stepMeters. */
  maxSteps?: number
}
export const DEFAULT_SIGHTLINE_OPTIONS: SightlineOptions = {
  observerHeightMeters: 1.6,
  targetOffsetMeters: 0,
  stepMeters: 20,
  maxDistanceMeters: 12000,
  refractionCoefficient: 0.13,
  clearanceMeters: 0.5,
}
export type SightlineResult = {
  visible: boolean
  distanceMeters: number
  blockedAtMeters: number | null
  status: 'visible' | 'occluded' | 'unknown' | 'out-of-range'
}
export function earthCurvatureDropMeters(distance: number, refraction = 0.13): number {
  return ((1 - refraction) * distance * distance) / (2 * EARTH_RADIUS_METERS)
}
export function haversineMeters(a: GeoPoint, b: GeoPoint): number {
  const rad = Math.PI / 180
  const h =
    Math.sin(((b.lat - a.lat) * rad) / 2) ** 2 +
    Math.cos(a.lat * rad) * Math.cos(b.lat * rad) * Math.sin(((b.lng - a.lng) * rad) / 2) ** 2
  return 2 * EARTH_RADIUS_METERS * Math.asin(Math.min(1, Math.sqrt(h)))
}
export function bearingDegrees(a: GeoPoint, b: GeoPoint): number {
  const r = Math.PI / 180,
    d = (b.lng - a.lng) * r
  return (
    (Math.atan2(
      Math.sin(d) * Math.cos(b.lat * r),
      Math.cos(a.lat * r) * Math.sin(b.lat * r) - Math.sin(a.lat * r) * Math.cos(b.lat * r) * Math.cos(d),
    ) /
      r +
      360) %
    360
  )
}
export function testSightline(
  source: ElevationSource,
  observer: GroundPoint,
  target: GroundPoint,
  options: SightlineOptions,
  canopy?: CanopySource,
): SightlineResult {
  const distanceMeters = haversineMeters(observer, target)
  const answer = (status: SightlineResult['status'], blockedAtMeters: number | null = null): SightlineResult => ({
    status,
    visible: status === 'visible',
    distanceMeters,
    blockedAtMeters,
  })
  if (!Number.isFinite(distanceMeters)) return answer('unknown')
  if (distanceMeters > options.maxDistanceMeters) return answer('out-of-range')
  const eye = observer.groundElevationMeters + options.observerHeightMeters
  const targetHeight = target.groundElevationMeters + options.targetOffsetMeters
  if (!Number.isFinite(eye) || !Number.isFinite(targetHeight)) return answer('unknown')
  if (distanceMeters < 1) return answer('visible')
  if (!(options.stepMeters > 0)) throw new Error('Sightline step must be positive.')
  const steps = Math.min(options.maxSteps ?? 1200, Math.max(2, Math.ceil(distanceMeters / options.stepMeters)))
  const start = lngLatToMercator(observer.lng, observer.lat),
    end = lngLatToMercator(target.lng, target.lat)
  const slope =
    (targetHeight - earthCurvatureDropMeters(distanceMeters, options.refractionCoefficient) - eye) / distanceMeters
  let unknown = false
  for (let i = 1; i < steps; i++) {
    const f = i / steps,
      distance = distanceMeters * f
    const x = start[0] + (end[0] - start[0]) * f,
      y = start[1] + (end[1] - start[1]) * f
    const ll = source.elevationAtMercator ? null : mercatorToLngLat(x, y)
    const ground = source.elevationAtMercator ? source.elevationAtMercator(x, y) : source.elevationAt(ll![0], ll![1])
    const height = canopy ? canopy.heightAtMercator(x, y) : 0
    if (!Number.isFinite(ground) || !Number.isFinite(height)) {
      unknown = true
      continue
    }
    const limit =
      eye +
      slope * distance +
      earthCurvatureDropMeters(distance, options.refractionCoefficient) +
      options.clearanceMeters
    // A known obstruction establishes occlusion even if another part of the profile is unknown.
    if (ground + height > limit) return answer('occluded', distance)
  }
  return answer(unknown ? 'unknown' : 'visible')
}
export type CorridorStation = GeoPoint & { distanceAlongMeters: number }
export function lineLengthMeters(coordinates: ReadonlyArray<readonly [number, number]>): number {
  let length = 0
  for (let i = 1; i < coordinates.length; i++)
    length += haversineMeters(
      { lng: coordinates[i - 1][0], lat: coordinates[i - 1][1] },
      { lng: coordinates[i][0], lat: coordinates[i][1] },
    )
  return length
}
export function sampleAlongLine(
  coordinates: ReadonlyArray<readonly [number, number]>,
  spacingMeters: number,
  maxStations = 400,
): CorridorStation[] {
  if (!coordinates.length) return []
  if (!(spacingMeters > 0) || !Number.isFinite(spacingMeters)) throw new Error('Station spacing must be positive.')
  const total = lineLengthMeters(coordinates)
  const first: CorridorStation = { lng: coordinates[0][0], lat: coordinates[0][1], distanceAlongMeters: 0 }
  if (!total) return [first]
  const spacing = Math.max(spacingMeters, total / Math.max(1, maxStations - 1)),
    output = [first]
  let segment = 1,
    startDistance = 0
  const segmentLength = (i: number) =>
    haversineMeters(
      { lng: coordinates[i - 1][0], lat: coordinates[i - 1][1] },
      { lng: coordinates[i][0], lat: coordinates[i][1] },
    )
  let length = segmentLength(segment)
  for (let distance = spacing; distance < total - spacing * 0.5; distance += spacing) {
    while (segment < coordinates.length - 1 && (length === 0 || startDistance + length < distance)) {
      startDistance += length
      length = segmentLength(++segment)
    }
    const t = length ? (distance - startDistance) / length : 0
    output.push({
      lng: coordinates[segment - 1][0] + t * (coordinates[segment][0] - coordinates[segment - 1][0]),
      lat: coordinates[segment - 1][1] + t * (coordinates[segment][1] - coordinates[segment - 1][1]),
      distanceAlongMeters: distance,
    })
  }
  const last = coordinates[coordinates.length - 1]
  output.push({ lng: last[0], lat: last[1], distanceAlongMeters: total })
  return output
}
export type GridSample = GeoPoint & { areaMeters: number; fallback?: boolean }
export function polygonGridSamples(geometry: PolygonGeometry, spacingMeters: number): GridSample[] {
  if (!(spacingMeters > 0) || !Number.isFinite(spacingMeters)) throw new Error('Grid spacing must be positive.')
  const output: GridSample[] = []
  for (const rings of polygonParts(geometry)) {
    const component: GeoJSON.Polygon = { type: 'Polygon', coordinates: rings }
    const [minLng, minLat, maxLng, maxLat] = polygonBounds(component)
    if (!Number.isFinite(minLng)) continue
    const dLat = spacingMeters / metersPerDegree((minLat + maxLat) / 2).lat,
      before = output.length
    const candidates =
      Math.ceil((maxLat - minLat) / dLat) *
      Math.ceil(((maxLng - minLng) * metersPerDegree((minLat + maxLat) / 2).lng) / spacingMeters)
    if (candidates > 2_000_000)
      throw new Error(
        'The polygon is too elongated for this grid. Simplify/split the geometry or lower the sample budget.',
      )
    for (let lat = minLat + dLat / 2; lat <= maxLat; lat += dLat) {
      const dLng = spacingMeters / Math.max(1, metersPerDegree(lat).lng)
      for (let lng = minLng + dLng / 2; lng <= maxLng; lng += dLng)
        if (pointInPolygon(component, lng, lat)) output.push({ lng, lat, areaMeters: spacingMeters ** 2 })
    }
    if (before === output.length) {
      const point = polygonInteriorPoint(component),
        area = polygonAreaMeters(component)
      if (point && area > 0) output.push({ ...point, areaMeters: area, fallback: true })
    }
  }
  return output
}
export function spacingForSampleBudget(geometry: PolygonGeometry, budget: number, minSpacingMeters: number): number {
  return Math.max(minSpacingMeters, Math.sqrt(polygonAreaMeters(geometry) / Math.max(1, budget)))
}
export type Vector3 = [x: number, y: number, z: number]
export function terrainNormal(source: ElevationSource, lng: number, lat: number, spacingMeters: number): Vector3 {
  const scale = metersPerDegree(lat),
    dx = spacingMeters / Math.max(1, scale.lng),
    dy = spacingMeters / scale.lat
  const e = source.elevationAt(lng + dx, lat),
    w = source.elevationAt(lng - dx, lat),
    n = source.elevationAt(lng, lat + dy),
    s = source.elevationAt(lng, lat - dy)
  if (![e, w, n, s].every(Number.isFinite)) return [NaN, NaN, NaN]
  const x = (e - w) / (2 * spacingMeters),
    y = (n - s) / (2 * spacingMeters),
    length = Math.hypot(x, y, 1)
  return [-x / length, -y / length, 1 / length]
}
/** Small-facet solid angle. Input area is HORIZONTAL, so dA_surface = dA_plan / normal.z. */
export function apparentSolidAngle(
  observer: GroundPoint & { eyeHeightMeters: number },
  sample: GroundPoint,
  sampleAreaMeters: number,
  normal: Vector3,
): number {
  if (!normal.every(Number.isFinite) || !(normal[2] > 1e-8)) return 0
  const scale = metersPerDegree(sample.lat),
    east = (observer.lng - sample.lng) * scale.lng,
    north = (observer.lat - sample.lat) * scale.lat
  const up = observer.groundElevationMeters + observer.eyeHeightMeters - sample.groundElevationMeters,
    distance = Math.hypot(east, north, up)
  if (!Number.isFinite(distance) || distance < 1) return 0
  const incidence = Math.max(0, (normal[0] * east + normal[1] * north + normal[2] * up) / distance)
  return ((sampleAreaMeters / normal[2]) * incidence) / (distance * distance)
}

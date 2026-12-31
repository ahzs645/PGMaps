import { metersPerDegree } from '@pgmaps/geo-toolkit/terrain/sightline'
import type { ElevationSource } from './terrain'

export type Vector3 = [x: number, y: number, z: number]

/** The unit normal of the ground (east, north, up) from its height `spacingMeters` away on four sides; NaN where any is missing. */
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

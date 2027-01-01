import type { PublicationSource } from './model'

export type Bounds = [number, number, number, number]

export function extend(bounds: Bounds, x: number, y: number) {
  bounds[0] = Math.min(bounds[0], x)
  bounds[1] = Math.min(bounds[1], y)
  bounds[2] = Math.max(bounds[2], x)
  bounds[3] = Math.max(bounds[3], y)
}

/** Keep method discovery lightweight. Full geometry validation happens before projection. */
export function localUtm([west, south, east, north]: Bounds, inCrs?: number) {
  const zone = Math.min(60, Math.floor(((west + east) / 2 + 180) / 6) + 1)
  const epsg = inCrs ?? (south + north < 0 ? 32700 : 32600) + zone
  const central = (epsg % 100) * 6 - 183
  return south >= -80 && north <= 84 && west >= central - 6 && east <= central + 6 ? epsg : undefined
}

export function hasLocalPoints(source: PublicationSource) {
  if (source.geometry !== 'point' || !source.features.length) return false
  const geo: Bounds = [Infinity, Infinity, -Infinity, -Infinity]
  for (const { geometry } of source.features) {
    if (geometry?.type !== 'Point' || !Array.isArray(geometry.coordinates)) return false
    extend(geo, geometry.coordinates[0], geometry.coordinates[1])
  }
  return localUtm(geo) !== undefined
}

/**
 * Geographic boxes round the roads (`groundLayers.ts` re-exports them), apart so the regional DEM's
 * atoms (`state/regionalGround.ts`) read them without the terrain loader. Free of DOM and network access.
 */
import type { Coordinate } from './types'

/** The geographic box round some points, `marginM` wider each way, or null with none. */
export function regionalBox(points: readonly Coordinate[], marginM: number): [number, number, number, number] | null {
  const finite = points.filter(([lon, lat]) => Number.isFinite(lon) && Number.isFinite(lat))
  if (!finite.length) return null
  const lons = finite.map((p) => p[0]),
    lats = finite.map((p) => p[1])
  const south = Math.min(...lats),
    north = Math.max(...lats)
  const dLat = marginM / 111_320
  const dLon = marginM / (111_320 * Math.max(0.05, Math.cos((((south + north) / 2) * Math.PI) / 180)))
  return [Math.min(...lons) - dLon, south - dLat, Math.max(...lons) + dLon, north + dLat]
}

/** Whether a box holds another. */
export function boxHolds(outer: readonly number[], inner: readonly number[]): boolean {
  return outer[0] <= inner[0] && outer[1] <= inner[1] && outer[2] >= inner[2] && outer[3] >= inner[3]
}

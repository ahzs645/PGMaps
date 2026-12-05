import booleanPointInPolygon from '@turf/boolean-point-in-polygon'
import { distanceKm, geometryBounds } from '@/lib/geo'
import area from '@turf/area'
import intersect from '@turf/intersect'
import union from '@turf/union'
import { point } from '@turf/helpers'
import type { ScoreBuilderRegion } from '../types'

/** A polygon (e.g. a buffered park) pre-tagged with its bounding box for cheap overlap checks. */
export interface ParkBufferRecord {
  feature: GeoJSON.Feature<GeoJSON.Polygon | GeoJSON.MultiPolygon>
  bounds: [number, number, number, number]
}

export function computeMedian(values: number[]): number {
  if (!values.length) return 0
  const sorted = [...values].sort((a, b) => a - b)
  const midpoint = Math.floor(sorted.length / 2)
  if (sorted.length % 2 === 1) return sorted[midpoint]
  return (sorted[midpoint - 1] + sorted[midpoint]) / 2
}

export function bboxCenter(geometry: GeoJSON.Geometry): [number, number] | null {
  const bounds = geometryBounds(geometry)
  if (!bounds) return null
  return [(bounds[0] + bounds[2]) / 2, (bounds[1] + bounds[3]) / 2]
}

export function featurePoint(feature: GeoJSON.Feature): GeoJSON.Feature<GeoJSON.Point> | null {
  if (!feature.geometry) return null
  if (feature.geometry.type === 'Point') return feature as GeoJSON.Feature<GeoJSON.Point>
  const center = bboxCenter(feature.geometry)
  return center ? point(center) : null
}

/** The combined bounds of a set of regions, or null when there are none. */
export function regionsBounds(
  regions: Array<{ bounds: [number, number, number, number] }>,
): [number, number, number, number] | null {
  if (!regions.length) return null
  return regions.reduce<[number, number, number, number]>(
    (bounds, region) => [
      Math.min(bounds[0], region.bounds[0]),
      Math.min(bounds[1], region.bounds[1]),
      Math.max(bounds[2], region.bounds[2]),
      Math.max(bounds[3], region.bounds[3]),
    ],
    [Infinity, Infinity, -Infinity, -Infinity],
  )
}

export function regionCenter(region: ScoreBuilderRegion): [number, number] {
  return [(region.bounds[0] + region.bounds[2]) / 2, (region.bounds[1] + region.bounds[3]) / 2]
}

export { distanceKm, geometryBounds }

const GRID_CELL_DEGREES = 0.05
const KM_PER_DEGREE_LATITUDE = 110

/**
 * Point records bucketed by a coarse lon/lat grid, so asking for the records near one
 * region does not walk every record in the dataset. Without it, scoring costs regions ×
 * records for each of a dozen datasets, which froze the page on large study areas.
 * `near` returns candidates only: callers still run their exact test on each one.
 */
export class PointGrid<T> {
  private readonly cells = new Map<string, T[]>()

  constructor(records: readonly T[], position: (record: T) => readonly [number, number]) {
    for (const record of records) {
      const [lng, lat] = position(record)
      const key = `${Math.floor(lng / GRID_CELL_DEGREES)}:${Math.floor(lat / GRID_CELL_DEGREES)}`
      const cell = this.cells.get(key)
      if (cell) cell.push(record)
      else this.cells.set(key, [record])
    }
  }

  near(bounds: readonly [number, number, number, number]): T[] {
    const [west, south, east, north] = bounds
    const minColumn = Math.floor(west / GRID_CELL_DEGREES)
    const maxColumn = Math.floor(east / GRID_CELL_DEGREES)
    const minRow = Math.floor(south / GRID_CELL_DEGREES)
    const maxRow = Math.floor(north / GRID_CELL_DEGREES)
    const found: T[] = []
    // A province-sized region spans more cells than exist, so walk whichever is shorter.
    if ((maxColumn - minColumn + 1) * (maxRow - minRow + 1) > this.cells.size) {
      for (const [key, cell] of this.cells) {
        const [column, row] = key.split(':').map(Number)
        if (column >= minColumn && column <= maxColumn && row >= minRow && row <= maxRow) found.push(...cell)
      }
      return found
    }
    for (let column = minColumn; column <= maxColumn; column += 1) {
      for (let row = minRow; row <= maxRow; row += 1) {
        const cell = this.cells.get(`${column}:${row}`)
        if (cell) found.push(...cell)
      }
    }
    return found
  }
}

/** A box around `origin` that holds everything within `maxKm` of it. */
export function boundsAround(origin: [number, number], maxKm: number): [number, number, number, number] {
  const [lng, lat] = origin
  const latitudeSpan = maxKm / KM_PER_DEGREE_LATITUDE
  const cosine = Math.max(0.1, Math.cos((Math.min(89, Math.abs(lat) + latitudeSpan) * Math.PI) / 180))
  const longitudeSpan = latitudeSpan / cosine
  return [lng - longitudeSpan, lat - latitudeSpan, lng + longitudeSpan, lat + latitudeSpan]
}

/** `catchmentAccess` over a grid; same result, without measuring to every point in the dataset. */
export function gridCatchmentAccess<T extends { lng: number; lat: number }>(
  origin: [number, number],
  grid: PointGrid<T>,
  maxKm: number,
): number {
  return catchmentAccess(origin, grid.near(boundsAround(origin, maxKm)), maxKm)
}

/** Linear access score in [0, 1]: 1 at the origin, 0 at or beyond `maxKm` from the nearest point. */
export function catchmentAccess(
  origin: [number, number],
  points: Array<{ lng: number; lat: number }>,
  maxKm: number,
): number {
  if (!points.length) return 0
  const best = points.reduce((minimum, pointRecord) => {
    return Math.min(minimum, distanceKm(origin, [pointRecord.lng, pointRecord.lat]))
  }, Infinity)
  if (!Number.isFinite(best) || best > maxKm) return 0
  return Math.max(0, Math.min(1, 1 - best / maxKm))
}

export function featureLengthKm(feature: GeoJSON.Feature): number {
  const propertyLength = Number(feature.properties?.Shape__Length)
  if (Number.isFinite(propertyLength) && propertyLength > 0) return propertyLength / 1000
  return 0
}

export function featureCount(feature: GeoJSON.Feature): number {
  const crashCount = Number(feature.properties?.crashCount ?? feature.properties?.Crashes ?? feature.properties?.count)
  return Number.isFinite(crashCount) && crashCount > 0 ? crashCount : 1
}

export function boundsOverlap(a: [number, number, number, number], b: [number, number, number, number]): boolean {
  return a[0] <= b[2] && a[2] >= b[0] && a[1] <= b[3] && a[3] >= b[1]
}

/** Share of a region's area covered by the union of buffer polygons, clamped to [0, 1]. */
export function bufferedAccessShare(region: ScoreBuilderRegion, bufferRecords: ParkBufferRecord[]): number {
  if (region.areaKm2 <= 0 || bufferRecords.length === 0) return 0

  const relevantBuffers = bufferRecords.filter((record) => boundsOverlap(region.bounds, record.bounds))
  if (!relevantBuffers.length) return 0

  let merged: GeoJSON.Feature<GeoJSON.Polygon | GeoJSON.MultiPolygon> | null = null
  let fallbackAreaSqKm = 0

  relevantBuffers.forEach((record) => {
    try {
      const clipped = intersect(
        region.feature as GeoJSON.Feature<GeoJSON.Polygon | GeoJSON.MultiPolygon>,
        record.feature,
      ) as GeoJSON.Feature<GeoJSON.Polygon | GeoJSON.MultiPolygon> | null
      if (!clipped) return
      fallbackAreaSqKm += area(clipped) / 1_000_000
      if (!merged) {
        merged = clipped
        return
      }
      merged = (union(merged, clipped) as GeoJSON.Feature<GeoJSON.Polygon | GeoJSON.MultiPolygon> | null) ?? merged
    } catch {
      // Invalid source geometries should not break the whole scoring run.
    }
  })

  const accessAreaSqKm = merged ? area(merged) / 1_000_000 : fallbackAreaSqKm
  return Math.max(0, Math.min(1, accessAreaSqKm / region.areaKm2))
}

export function estimateCanopyAreaSqKm(dbh: number | null, treeAge: number | null): number {
  const radiusM = dbh && dbh > 60 ? 8 : dbh && dbh > 30 ? 6 : dbh && dbh > 15 ? 4 : treeAge && treeAge > 25 ? 5 : 2
  return (Math.PI * radiusM * radiusM) / 1_000_000
}

export type FacilityHazard = 'Low' | 'Moderate' | 'High'

/**
 * The first of a facility's ratings that is Low, Moderate or High: an "Unknown"
 * current rating falls back to the listed one, and neither gives `null`.
 */
export function facilityHazard(...ratings: Array<string | null | undefined>): FacilityHazard | null {
  for (const rating of ratings) {
    const normalized = (rating || '').trim().toLowerCase()
    if (normalized === 'low') return 'Low'
    if (normalized === 'moderate') return 'Moderate'
    if (normalized === 'high') return 'High'
  }
  return null
}

/**
 * A facility's health-authority hazard rating on a 0–1 scale (Low 0, Moderate 0.5,
 * High 1). Unknown or missing ratings are `null`: they are left out of the food
 * risk average, never read as a middling risk.
 */
export function hazardWeight(rating: string | null | undefined): number | null {
  switch ((rating || '').trim().toLowerCase()) {
    case 'low':
      return 0
    case 'moderate':
      return 0.5
    case 'high':
      return 1
    default:
      return null
  }
}

export function computeValueGrowth(history: number[] | null | undefined): number | null {
  if (!history || history.length < 2) return null
  const first = history[0]
  const last = history[history.length - 1]
  if (!Number.isFinite(first) || !Number.isFinite(last) || first <= 0) return null
  return (last - first) / first
}

export function isInRegion(
  lng: number,
  lat: number,
  feature: GeoJSON.Feature<GeoJSON.Point>,
  region: { bounds: [number, number, number, number]; feature: GeoJSON.Feature },
): boolean {
  const [west, south, east, north] = region.bounds
  if (lng < west || lng > east || lat < south || lat > north) return false
  return booleanPointInPolygon(feature, region.feature as GeoJSON.Feature<GeoJSON.Polygon | GeoJSON.MultiPolygon>)
}

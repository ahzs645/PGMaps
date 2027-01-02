import RBush from 'rbush'
import { boundsCenter, featureCollectionBounds, geometryBounds, nearestFeature } from '@pgmaps/geo-toolkit/calculations'
import { computePointMetricRecipe, pointRecordsFromFeatureCollection } from '@pgmaps/geo-toolkit/index-lab'
import { siteLineLengthM, type BuildingSummary, type BuildingUseSummary } from '@pgmaps/geo-toolkit/planning'
import { intersectionAreaM2 } from '../study'
import type { BBox, ContextData, StudyBuilding } from '../types'

/** A missing input is distinct from an available inventory with no matches. */
export interface ScanContext {
  streetsM: number | null
  cyclingM: number | null
  stops: number | null
  trees: number | null
  parksM2: number | null
}

function overlaps(site: BBox, bounds: BBox | null) {
  return bounds && bounds[2] >= site[0] && bounds[0] <= site[2] && bounds[3] >= site[1] && bounds[1] <= site[3]
}

function pointCount(site: GeoJSON.Polygon, areaM2: number, source: 'stops' | 'trees', data: ContextData) {
  const region = {
    id: 'site',
    areaKm2: areaM2 / 1e6,
    feature: { type: 'Feature' as const, geometry: site, properties: {} },
  }
  const [result] = computePointMetricRecipe(
    {
      id: source,
      label: source,
      source,
      operation: 'pointCountInPolygon',
      direction: 'higherIsBetter',
      proxyLevel: 'proxy',
      format: 'count',
    },
    [region],
    pointRecordsFromFeatureCollection(data[source]),
  )
  return result.value
}

/** Sum separately, as with footprints. A broken ring must not silently lower the total. */
function parkArea(site: GeoJSON.Polygon, bounds: BBox, parks: ContextData['parks']) {
  let total = 0
  for (const { geometry } of parks.features) {
    if (!overlaps(bounds, geometryBounds(geometry))) continue
    try {
      const area = intersectionAreaM2(geometry, site)
      if (!Number.isFinite(area) || area < 0) return null
      total += area
    } catch {
      return null
    }
  }
  return total
}

/** Suppress City comparisons for a footprint file completely outside the loaded layers. */
export function scanContext(
  site: GeoJSON.Polygon,
  areaM2: number,
  data: ContextData,
  unavailable: readonly (keyof ContextData)[],
): ScanContext | null {
  const bounds = geometryBounds(site)
  if (!bounds || !Object.values(data).some((collection) => overlaps(bounds, featureCollectionBounds(collection))))
    return null
  return {
    streetsM: unavailable.includes('streets') ? null : siteLineLengthM(site, data.streets.features),
    cyclingM: unavailable.includes('cycling') ? null : siteLineLengthM(site, data.cycling.features),
    stops: unavailable.includes('stops') ? null : pointCount(site, areaM2, 'stops', data),
    trees: unavailable.includes('trees') ? null : pointCount(site, areaM2, 'trees', data),
    parksM2: unavailable.includes('parks') ? null : parkArea(site, bounds, data.parks),
  }
}

type Near = { name: string; metres: number }
type Distances = Map<string, Near>
export const ACCESS_SOURCES = ['stops', 'trees', 'parks'] as const
export type AccessDistances = Record<(typeof ACCESS_SOURCES)[number], Distances | null>

type IndexItem = {
  minX: number
  minY: number
  maxX: number
  maxY: number
  feature: GeoJSON.Feature<GeoJSON.Point | GeoJSON.Polygon | GeoJSON.MultiPolygon>
}

/** Index the entire inventory once. A feature outside the study boundary
 * may still be closest to a footprint centre. No radius enters this lookup. */
function proximityIndex(source: ContextData['stops' | 'trees' | 'parks'], fallback: string) {
  const items: IndexItem[] = []
  for (const feature of source.features) {
    const box = geometryBounds(feature.geometry)
    if (box) items.push({ minX: box[0], minY: box[1], maxX: box[2], maxY: box[3], feature })
  }
  if (!items.length) return null
  const index = new RBush<IndexItem>().load(items)
  const search = ([minX, minY, maxX, maxY]: BBox) =>
    index.search({ minX, minY, maxX, maxY }).map((item) => item.feature)
  // Reuse geometry shared by both scenarios and unchanged after attribute edits.
  const cache = new WeakMap<StudyBuilding['geometry'], Near>()
  return (buildings: readonly StudyBuilding[]) => {
    const distances: Distances = new Map()
    for (const { id, geometry } of buildings) {
      let closest = cache.get(geometry)
      if (!closest) {
        const centre = boundsCenter(geometry)
        if (!centre) continue
        const hit = nearestFeature({ lng: centre[0], lat: centre[1] }, search)
        if (!hit) continue
        closest = { name: String(hit.feature.properties?.name || fallback), metres: hit.metres }
        cache.set(geometry, closest)
      }
      distances.set(id, closest)
    }
    return distances
  }
}

export function createAccessLookup(data: ContextData, unavailable: readonly (keyof ContextData)[]) {
  // Build each index on the first Access or CSV request, keeping Form and Use cheap.
  function prepare(key: keyof AccessDistances, fallback: string) {
    let query: ReturnType<typeof proximityIndex> | undefined
    return (buildings: readonly StudyBuilding[]) => {
      if (query === undefined) query = unavailable.includes(key) ? null : proximityIndex(data[key], fallback)
      return query?.(buildings) ?? null
    }
  }
  const stops = prepare('stops', 'Transit stop')
  const trees = prepare('trees', 'Mapped tree')
  const parks = prepare('parks', 'Park or open space')
  return (buildings: readonly StudyBuilding[]): AccessDistances => ({
    stops: stops(buildings),
    trees: trees(buildings),
    parks: parks(buildings),
  })
}

export function farthestDistance(distances: Distances | null | undefined) {
  let farthest: { id: string; metres: number } | null = null
  for (const [id, { metres }] of distances ?? []) if (!farthest || metres > farthest.metres) farthest = { id, metres }
  return farthest
}

export function withinRadius(distances: Distances | null | undefined, radiusM: number) {
  if (!distances?.size) return null
  let count = 0
  for (const { metres } of distances.values()) if (metres <= radiusM) count++
  return count
}

export function supportedFloorArea(summary: BuildingUseSummary | BuildingSummary) {
  return summary.count > 0 && summary.missingFloors === summary.count ? null : summary.floorAreaM2
}

export function recordsPerHectare(count: number, areaM2: number) {
  return areaM2 > 0 ? (count * 10_000) / areaM2 : null
}

export function streetKmPerKm2(streetsM: number | null, areaM2: number) {
  return streetsM != null && areaM2 > 0 ? (streetsM * 1_000) / areaM2 : null
}

/** A what-if for explicitly residential floor space only. Unknown use never contributes. */
export function homeCapacity(summary: BuildingSummary, grossM2PerHome: number) {
  const residential = summary.byUse.find((item) => item.use?.toLowerCase() === 'residential')
  const area = residential && supportedFloorArea(residential)
  if (area == null || !Number.isFinite(grossM2PerHome) || grossM2PerHome <= 0) return null
  return Math.floor(area / grossM2PerHome)
}

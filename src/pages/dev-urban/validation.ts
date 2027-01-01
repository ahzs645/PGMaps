import { readLabel } from './label'
import { intersectionAreaM2 } from './study'
import { parseStreetProfile } from './street/parse'
import { streetMax } from './street/profile'
import {
  boundsCenter,
  distanceKm,
  geometryBounds,
  pointInPolygon,
  polygonAreaMeters,
  polygonBounds,
  polygonEdgesIntersect,
  polygonInteriorsMayOverlap,
  polygonParts,
} from '@pgmaps/geo-toolkit/calculations'
import { localPoint, streetBandPolygons, validateFloorUses } from '@pgmaps/geo-toolkit/planning'
import type { Corridor, LngLat, SiteBuilding, UrbanScenario } from './types'

export const MAX_FIXED_STREETS = 20
export const MAX_BUILDINGS = 1000
export const MAX_VERTICES = 60000
const MAX_RING_TOTAL = 2000
export const MAX_SIZE_M = 20000
export const MAX_GEOMETRY_BYTES = 10_000_000
type Footprint = SiteBuilding['geometry']

function assert(ok: unknown, message: string): asserts ok {
  if (!ok) throw new Error(message)
}

export { readLabel }

export function numeric(value: unknown, name: string, min: number, max: number, whole = false) {
  assert(
    typeof value === 'number' &&
      Number.isFinite(value) &&
      value >= min &&
      value <= max &&
      (!whole || Number.isInteger(value)),
    `Use ${whole ? 'a whole number' : 'a value'} from ${min} to ${max} for ${name}.`,
  )
  return value
}

function position(value: unknown): LngLat {
  assert(
    Array.isArray(value) &&
      value.length >= 2 &&
      Number.isFinite(value[0]) &&
      Number.isFinite(value[1]) &&
      Math.abs(value[0]) <= 180 &&
      Math.abs(value[1]) <= 85,
    'Use WGS84 longitude and latitude, between 85° south and 85° north.',
  )
  return [value[0], value[1]]
}

function checkSize(geometry: Footprint) {
  const [w, s, e, n] = geometryBounds(geometry)!
  const [width, height] = localPoint([w, (s + n) / 2], [e, n])
  assert(
    Math.max(width, height * 2) <= MAX_SIZE_M + 0.01,
    'Keep the study area and each footprint within 20 km in both directions.',
  )
}

/** Validate before running polygon overlay. Only 2D WGS84 positions enter the map. */
export function readFootprint(input: unknown, budget = { left: MAX_VERTICES }): Footprint {
  const geometry = input as Partial<Footprint> | null
  assert(
    geometry && (geometry.type === 'Polygon' || geometry.type === 'MultiPolygon'),
    'Use Polygon or MultiPolygon footprints.',
  )
  const groups = geometry.type === 'Polygon' ? [geometry.coordinates] : geometry.coordinates
  assert(Array.isArray(groups) && groups.length, 'A footprint needs at least one polygon.')
  let count = 0
  const polygons = groups.map((group) => {
    assert(Array.isArray(group) && group.length, 'A polygon needs an outer ring.')
    const rings = group.map((ring) => {
      assert(Array.isArray(ring) && ring.length >= 4, 'Each ring needs three corners and a closing point.')
      count += ring.length
      budget.left -= ring.length
      assert(
        count <= MAX_RING_TOTAL && budget.left >= 0,
        'Use up to 2,000 points per polygon feature and 60,000 per inventory.',
      )
      const coordinates = ring.map(position)
      const [x, y] = coordinates[0]
      const end = coordinates[coordinates.length - 1]
      assert(x === end[0] && y === end[1], 'Close each polygon ring at its first point.')
      assert(new Set(coordinates.map((p) => p.join(','))).size === coordinates.length - 1, 'Remove repeated corners.')
      return coordinates
    })
    const outer: GeoJSON.Polygon = { type: 'Polygon', coordinates: [rings[0]] }
    const holes = rings.slice(1).map((ring) => {
      const polygon: GeoJSON.Polygon = { type: 'Polygon', coordinates: [ring] }
      return { polygon, box: polygonBounds(polygon), point: ring[0] }
    })
    // With crossing edges checked separately below, one vertex detects nested holes.
    for (const hole of holes) {
      const [x, y] = hole.point
      assert(pointInPolygon(outer, x, y), 'Keep holes inside their polygon.')
      for (const other of holes) {
        const box = other.box
        if (other === hole || x < box[0] || x > box[2] || y < box[1] || y > box[3]) continue
        assert(!pointInPolygon(other.polygon, x, y), 'Polygon holes cannot overlap.')
      }
    }
    const polygon: GeoJSON.Polygon = { type: 'Polygon', coordinates: rings }
    assert(polygonAreaMeters(polygon) > 0, 'A footprint must have a positive area.')
    assert(!polygonEdgesIntersect(polygon), 'Polygon edges cannot cross or touch each other.')
    return rings
  })
  const result: Footprint =
    geometry.type === 'Polygon'
      ? { type: 'Polygon', coordinates: polygons[0] }
      : { type: 'MultiPolygon', coordinates: polygons }
  checkSize(result)
  // Separate parts may meet at a corner, as they do in civic facility records.
  // Only a positive-area intersection indicates overlapping interiors.
  if (polygons.length === 1) return result
  const parts = polygons.map((coordinates): GeoJSON.Polygon => ({ type: 'Polygon', coordinates }))
  const boxes = parts.map(polygonBounds)
  for (const [i, part] of parts.entries()) {
    const [west, south, east, north] = boxes[i]
    for (let j = 0; j < i; j++) {
      const other = boxes[j]
      if (east <= other[0] || north <= other[1] || west >= other[2] || south >= other[3]) continue
      if (!polygonInteriorsMayOverlap(part, parts[j])) continue
      const common = intersectionAreaM2(part, parts[j])
      assert(common < 1e-6, 'Parts of one footprint cannot overlap.')
    }
  }
  return result
}

export function readSite(value: unknown) {
  const site = readFootprint(value)
  // A 5 m square can lose a few billionths of a square metre in the WGS84 round trip.
  assert(site.type === 'Polygon' && polygonAreaMeters(site) >= 25 - 1e-6, 'Use one study polygon of at least 25 m².')
  return site
}

function readCorridor(value: unknown, site: GeoJSON.Polygon): Corridor | null {
  if (value === null) return null
  assert(Array.isArray(value) && value.length === 2, 'Choose two street endpoints.')
  const corridor: Corridor = [position(value[0]), position(value[1])]
  const length = distanceKm(...corridor)
  // Local offsets and great-circle distances use Earth radii differing by about 1.4 ppm.
  const tolerance = length * 2e-6
  assert(length >= 0.001 - tolerance && length <= 20 + tolerance, 'Draw a street from 1 m to 20 km long.')
  // All widths must project from the same origin as the site model, even after moving the site.
  const centre = boundsCenter(site)!
  try {
    const [envelope] = streetBandPolygons(...corridor, [{ width: streetMax }])
    for (const [lng, lat] of envelope.coordinates[0]) localPoint(centre, [lng, lat])
  } catch (reason) {
    if (!(reason instanceof RangeError)) throw reason
    throw Error('The street and site cannot wrap across the antimeridian. Move or remove the street first.')
  }
  return corridor
}

export function readBuildings(input: unknown, old?: SiteBuilding[]) {
  if (input === old && old) return old
  assert(Array.isArray(input) && input.length <= MAX_BUILDINGS, 'Use up to 1,000 footprints per inventory.')
  const seen = new Set<string>()
  const originals = new Map(old?.map((building) => [building.id, building]))
  const budget = { left: MAX_VERTICES }
  return input.map((raw): SiteBuilding => {
    assert(raw && typeof raw === 'object', 'Expected a building record.')
    const b = raw as SiteBuilding
    const id = readLabel(b.id, 'building ID', 160)
    assert(!seen.has(id), 'Each building needs a unique ID.')
    seen.add(id)
    const original = originals.get(id)
    let geometry: Footprint
    if (original && original.geometry === b.geometry) {
      // Attribute-only edits should retain the validated shape and its cached measurements.
      geometry = original.geometry
      for (const group of polygonParts(geometry)) for (const ring of group) budget.left -= ring.length
      assert(budget.left >= 0, 'Use up to 60,000 vertices per inventory.')
      if (original === b) return b
    } else {
      geometry = readFootprint(b.geometry, budget)
    }
    const floors = b.floors === null ? null : numeric(b.floors, 'floors', 1, 300, true)
    const ranges = b.floorUses
    assert(ranges === undefined || (Array.isArray(ranges) && ranges.length <= 300), 'Use up to 300 floor ranges.')
    validateFloorUses(floors, ranges ?? [])
    const floorUses = ranges?.map(({ first, last, use }) => ({ first, last, use: readLabel(use, 'floor use') }))
    return {
      id,
      name: readLabel(b.name, 'building name'),
      source: readLabel(b.source, 'source', 160),
      geometry,
      use: b.use === null ? null : readLabel(b.use, 'building use'),
      floors,
      ...(floorUses?.length ? { floorUses } : {}),
      heightM: b.heightM === null ? null : numeric(b.heightM, 'height (m)', 0.1, 1200),
      groundM: b.groundM == null ? null : numeric(b.groundM, 'ground elevation (m)', -12000, 10000),
      year: b.year == null ? null : numeric(b.year, 'year', 1, 9999, true),
    }
  })
}

/** The optional previous scenario is trusted only for unchanged immutable records, never for a file. */
export function readScenario(value: unknown, previous?: UrbanScenario): UrbanScenario {
  assert(value && typeof value === 'object', 'Expected a studio scenario.')
  const scenario = value as UrbanScenario
  const site = previous && scenario.site === previous.site ? previous.site : readSite(scenario.site)
  const corridor = readCorridor(scenario.corridor, site)
  const fixed = scenario.fixedStreets
  assert(
    fixed === undefined || (Array.isArray(fixed) && fixed.length <= MAX_FIXED_STREETS),
    `Pin up to ${MAX_FIXED_STREETS} streets.`,
  )
  const fixedStreets =
    previous && site === previous.site && fixed === previous.fixedStreets
      ? fixed
      : fixed?.map((placement) => {
          const corridor = readCorridor(placement?.corridor, site)
          assert(corridor, 'A pinned street needs a centreline.')
          const profile = parseStreetProfile(placement.profile)
          assert(profile.bands.length, 'A pinned street needs at least one zone.')
          return { corridor, profile }
        })
  const baseline = readBuildings(scenario.baseline, previous?.baseline)
  return {
    site,
    baseline,
    proposed: scenario.proposed === scenario.baseline ? baseline : readBuildings(scenario.proposed, previous?.proposed),
    corridor,
    ...(fixedStreets?.length ? { fixedStreets } : {}),
    floorHeightM: numeric(scenario.floorHeightM, 'floor-to-floor height (m)', 2, 8),
  }
}

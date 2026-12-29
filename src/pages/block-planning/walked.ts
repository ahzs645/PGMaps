import type { Feature, FeatureCollection, LineString, Polygon, Position } from 'geojson'
import booleanPointInPolygon from '@turf/boolean-point-in-polygon'
import { lineLengthKm } from '@/lib/geo/mapSketch'

/** Furthest apart a walked line's ends may be and still be the edge of a block: 60 m, or a tenth of the line. */
const MOST_GAP_M = 60
const MOST_GAP_SHARE = 0.1
const metres = (line: Position[]) => lineLengthKm(line as [number, number][]) * 1000

/**
 * Lines whose ends meet, or nearly do, as polygons: a boundary walked with a GPS, or drawn as a path in Google
 * Earth. Polygons pass through. `gaps` are the metres closed with a straight line, and `open` counts the lines
 * left out because they do not come back to where they began.
 */
export function closeWalked(collection: FeatureCollection): {
  collection: FeatureCollection
  closed: number
  widestGap: number
  open: number
} {
  const features: Feature[] = []
  let closed = 0
  let widestGap = 0
  let open = 0
  for (const f of collection.features) {
    if (f.geometry?.type !== 'LineString') {
      features.push(f)
      continue
    }
    const line = (f.geometry as LineString).coordinates.map(([x, y]) => [x, y])
    const gap = metres([line[0], line[line.length - 1]])
    if (line.length < 4 || gap > Math.min(MOST_GAP_M, metres(line) * MOST_GAP_SHARE)) {
      open += 1
      features.push(f)
      continue
    }
    const ring = gap === 0 ? line : [...line, line[0]]
    closed += 1
    widestGap = Math.max(widestGap, gap)
    features.push({ ...f, geometry: { type: 'Polygon', coordinates: [ring] } satisfies Polygon })
  }
  return { collection: { ...collection, features }, closed, widestGap, open }
}

/**
 * Closed rings that share an `id` are one shape: the segments of one GPX track, which has no other way
 * to say that a block has a second part or ground left out of its middle. A ring inside another is a hole.
 */
export function joinRings(features: readonly Feature[]): Feature[] {
  const groups = new Map<unknown, Feature[]>()
  for (const f of features) {
    const key = f.id ?? f
    groups.set(key, [...(groups.get(key) ?? []), f])
  }
  return [...groups.values()].map((group): Feature => {
    const { type, properties } = group[0]
    const first = { type, properties, geometry: group[0].geometry }
    if (group.length === 1 || group.some((f) => f.geometry.type !== 'Polygon')) return first
    const rings = group.map((f) => (f.geometry as Polygon).coordinates[0])
    const within = (ring: Position[], other: Position[]) =>
      ring !== other &&
      booleanPointInPolygon({ type: 'Point', coordinates: ring[0] }, { type: 'Polygon', coordinates: [other] })
    const depth = (ring: Position[]) => rings.filter((other) => within(ring, other)).length
    const polygons = rings
      .filter((ring) => depth(ring) % 2 === 0)
      .map((ring) => [ring, ...rings.filter((hole) => within(hole, ring) && depth(hole) === depth(ring) + 1)])
    return {
      ...first,
      geometry:
        polygons.length === 1
          ? { type: 'Polygon', coordinates: polygons[0] }
          : { type: 'MultiPolygon', coordinates: polygons },
    }
  })
}

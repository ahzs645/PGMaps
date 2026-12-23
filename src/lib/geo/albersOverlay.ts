/**
 * Overlays in BC Albers on JSTS: projecting WGS84 shapes, intersections and unions that retry on a
 * coarser grid when JSTS fails to node them, and the footprint overlays the ground reads take
 * (`groundOverlay`: how much of a footprint each record covers, the footprint grown by a margin,
 * lines and points near it). Moved from the block planner's old forest calculation
 * (`src/pages/block-planning/oldForest/oldForest.ts`, which re-exports them) so the legal review
 * tool reads the ground through the same overlays. DOM- and network-free.
 */
import GeoJSONReader from 'jsts/org/locationtech/jts/io/GeoJSONReader.js'
import GeoJSONWriter from 'jsts/org/locationtech/jts/io/GeoJSONWriter.js'
import GeometryFactory from 'jsts/org/locationtech/jts/geom/GeometryFactory.js'
import type Geometry from 'jsts/org/locationtech/jts/geom/Geometry.js'
import BufferOp from 'jsts/org/locationtech/jts/operation/buffer/BufferOp.js'
import BufferParameters from 'jsts/org/locationtech/jts/operation/buffer/BufferParameters.js'
import DistanceOp from 'jsts/org/locationtech/jts/operation/distance/DistanceOp.js'
import OverlayOp from 'jsts/org/locationtech/jts/operation/overlay/OverlayOp.js'
import UnaryUnionOp from 'jsts/org/locationtech/jts/operation/union/UnaryUnionOp.js'
import PrecisionModel from 'jsts/org/locationtech/jts/geom/PrecisionModel.js'
import GeometryPrecisionReducer from 'jsts/org/locationtech/jts/precision/GeometryPrecisionReducer.js'
import IsValidOp from 'jsts/org/locationtech/jts/operation/valid/IsValidOp.js'
import TopologyPreservingSimplifier from 'jsts/org/locationtech/jts/simplify/TopologyPreservingSimplifier.js'
import polygonClipping from 'polygon-clipping'
import { albersToLngLat, lngLatToAlbers } from './bcAlbers'

// The global GeoJSON types: the road designer's standalone build lists no `geojson` package.
type LineString = GeoJSON.LineString
type MultiLineString = GeoJSON.MultiLineString
type MultiPoint = GeoJSON.MultiPoint
type MultiPolygon = GeoJSON.MultiPolygon
type Point = GeoJSON.Point
type Polygon = GeoJSON.Polygon
type Position = GeoJSON.Position

/** A WGS84 area: a block, a unit, a record's polygon. */
export type Shape = Polygon | MultiPolygon

export const SQ_M_PER_HA = 10_000

export const factory = new GeometryFactory()
export const reader = new GeoJSONReader(factory)
export const writer = new GeoJSONWriter()

/** Projected coordinates on a 1 cm grid: noise below that is what makes JSTS's overlays fail to node. */
const snap = ([x, y]: number[]) => [Math.round(x * 100) / 100, Math.round(y * 100) / 100]
/** Retries a failed overlay on a 10 cm grid, the usual cure for a non-noded intersection. */
export const coarse = new PrecisionModel(10)
/** The polygons of a geometry: an overlay can leave lines and points beside them, and JSTS's overlay refuses mixed collections. */
export function polygonal(g: Geometry): Geometry {
  const type = (x: Geometry) => (x as unknown as { getGeometryType(): string }).getGeometryType()
  if (type(g) !== 'GeometryCollection') return g
  const polys: Geometry[] = []
  const walk = (x: Geometry) => {
    const t = type(x)
    if (t === 'Polygon') polys.push(x)
    else if (t === 'MultiPolygon' || t === 'GeometryCollection')
      for (let i = 0; i < x.getNumGeometries(); i++) walk(x.getGeometryN(i))
  }
  walk(g)
  return factory.createMultiPolygon(polys as never) as unknown as Geometry
}

export function robust<T>(op: (...g: Geometry[]) => T, ...raw: Geometry[]): T {
  const inputs = raw.map(polygonal)
  try {
    return op(...inputs)
  } catch (e) {
    if (!(e instanceof Error) || !/non-noded|TopologyException|found non-noded/i.test(`${e.name} ${e.message}`)) throw e
    return op(...inputs.map((g) => GeometryPrecisionReducer.reduce(g, coarse)))
  }
}

/** WGS84 to BC Albers on the 1 cm grid; shared with the old forest and Mackenzie calculations. */
export const toAlbers = (shape: { type: string; coordinates: unknown }): Geometry => {
  const ring = (r: Position[]) => r.map(([x, y]) => snap(lngLatToAlbers(x, y)))
  const project = (c: unknown, depth: number): unknown =>
    depth === 0 ? ring(c as Position[]) : (c as unknown[]).map((x) => project(x, depth - 1))
  const depth = { LineString: -1, MultiLineString: 1, Polygon: 1, MultiPolygon: 2 }[shape.type]
  if (depth === undefined) throw Error(`Unexpected geometry ${shape.type}.`)
  const coordinates =
    depth === -1
      ? (shape.coordinates as Position[]).map(([x, y]) => lngLatToAlbers(x, y))
      : project(shape.coordinates, depth)
  let g = reader.read({ type: shape.type, coordinates })
  if (g.getDimension() === 2 && !IsValidOp.isValid(g)) g = BufferOp.bufferOp(g, 0)
  return g
}

export const area = (g: Geometry | null) => (g ? g.getArea() : 0)
/** Envelopes only: the overlay that follows finds whether they really meet. */
export const intersects = (a: Geometry, b: Geometry) => a.getEnvelopeInternal().intersects(b.getEnvelopeInternal())
export const intersection = (a: Geometry, b: Geometry): Geometry | null => {
  if (!intersects(a, b)) return null
  const g = robust((x, y) => OverlayOp.intersection(x, y), a, b)
  return g.isEmpty() || !(g.getArea() > 0) ? null : g
}
/**
 * Unions many polygons with polygon-clipping's sweep line: JSTS's cascaded union took 21 s for
 * A6's old stands (about 2,000 polygons) where this takes 0.4 s, with the same interior to the
 * hectare. JSTS takes over if both grids fail.
 */
export function manyUnion(list: Geometry[]): Geometry | null {
  if (list.length < 2) return union(list)
  const coords = list.flatMap((g) => {
    const j = writer.write(polygonal(g)) as { type: string; coordinates: unknown }
    return j.type === 'Polygon' ? [j.coordinates] : j.type === 'MultiPolygon' ? (j.coordinates as unknown[]) : []
  }) as number[][][][]
  if (!coords.length) return null
  // polygon-clipping can fail to find a segment on near-coincident vertices; a coarser grid cures it.
  for (const grid of [0.1, 1]) {
    try {
      const snapped = coords.map((poly) =>
        poly.map((ring) => ring.map(([x, y]) => [Math.round(x / grid) * grid, Math.round(y / grid) * grid])),
      ) as Parameters<typeof polygonClipping.union>[0][]
      const [first, ...rest] = snapped
      const out = polygonClipping.union(first, ...rest)
      return out.length ? reader.read({ type: 'MultiPolygon', coordinates: out }) : null
    } catch {
      // Try the coarser grid, then JSTS.
    }
  }
  return union(list)
}

export const union = (list: Geometry[]): Geometry | null =>
  list.length === 0
    ? null
    : list.length === 1
      ? list[0]
      : robust((c) => UnaryUnionOp.union(c), factory.createGeometryCollection(list))

/** Joins WGS84 polygons into one shape (the Map 2 reader's `union`). */
export function joinShapes(shapes: Shape[]): Shape {
  const joined = union(
    shapes.map((s) => {
      let g = reader.read(s)
      if (!IsValidOp.isValid(g)) g = BufferOp.bufferOp(g, 0)
      return g
    }),
  )
  if (!joined) throw Error('The unit has no polygons.')
  const out = writer.write(joined) as Shape
  if (out.type !== 'Polygon' && out.type !== 'MultiPolygon') throw Error('The unit’s polygons did not form an area.')
  return out
}

const extent = (ring: Position[]) => {
  const box = [Infinity, Infinity, -Infinity, -Infinity]
  for (const [x, y] of ring) {
    if (x < box[0]) box[0] = x
    if (y < box[1]) box[1] = y
    if (x > box[2]) box[2] = x
    if (y > box[3]) box[3] = y
  }
  return box
}
/** Degrees, about 100 m: far more than a boundary moves between WGS84 and the Albers grid. */
const REACH = 0.001
/**
 * The polygons and holes of a shape that can meet the footprint. One provincial record can hold
 * thousands of separate parts, and checking them all against each other stops a browser for minutes,
 * while the parts elsewhere cover none of the footprint.
 */
export function partsReaching(shape: Shape, footprint: Shape): Shape | null {
  const [w, s, e, n] = extent(
    (footprint.type === 'Polygon' ? [footprint.coordinates] : footprint.coordinates).flatMap((rings) => rings[0]),
  )
  const reaches = (ring: Position[]) => {
    const [west, south, east, north] = extent(ring)
    return west <= e + REACH && east >= w - REACH && south <= n + REACH && north >= s - REACH
  }
  const parts = (shape.type === 'Polygon' ? [shape.coordinates] : shape.coordinates)
    .filter((rings) => rings.length > 0 && reaches(rings[0]))
    .map((rings) => rings.filter(reaches))
  return parts.length ? { type: 'MultiPolygon', coordinates: parts } : null
}

/**
 * How much of a footprint each of `others` covers, in BC Albers hectares, through the same
 * projection and overlays as the calculation; `coveredHa` dissolves the overlaps, so ground two of
 * them share is counted once. Used for the grazing review's mapped evidence.
 */
export function overlapsWith(
  footprint: Shape,
  others: Shape[],
): { footprintHa: number; eachHa: number[]; coveredHa: number } {
  const base = toAlbers(footprint)
  const pieces = others.map((g) => {
    const near = partsReaching(g, footprint)
    return near && intersection(base, toAlbers(near))
  })
  const covered = manyUnion(pieces.filter((g): g is Geometry => g !== null))
  return {
    footprintHa: area(base) / SQ_M_PER_HA,
    eachHa: pieces.map((g) => area(g) / SQ_M_PER_HA),
    coveredHa: area(covered) / SQ_M_PER_HA,
  }
}

/** A line overlay's length, retried on the 10 cm grid if JSTS fails to node it. */
function lengthWithin(line: Geometry, within: Geometry): number {
  if (!intersects(line, within)) return 0
  try {
    return OverlayOp.intersection(line, within).getLength()
  } catch (e) {
    if (!(e instanceof Error) || !/non-noded|TopologyException/i.test(`${e.name} ${e.message}`)) throw e
    const [a, b] = [line, within].map((g) => GeometryPrecisionReducer.reduce(g, coarse))
    return OverlayOp.intersection(a, b).getLength()
  }
}

/** A BC Albers area back in WGS84. */
export function toLngLat(g: Geometry): Shape {
  const j = writer.write(polygonal(g)) as unknown as Shape
  const ring = (r: Position[]) => r.map(([x, y]) => albersToLngLat(x, y) as Position)
  return j.type === 'Polygon'
    ? { type: 'Polygon', coordinates: j.coordinates.map(ring) }
    : { type: 'MultiPolygon', coordinates: j.coordinates.map((poly) => poly.map(ring)) }
}

/** A shape without the strips and spikes narrower than `metres`. The rest of its edge stays where it was. */
export function withoutStrips(shape: Geometry, metres: number): Geometry {
  const square = new BufferParameters()
  square.setJoinStyle(BufferParameters.JOIN_MITRE)
  const thinned = BufferOp.bufferOp(shape, -metres / 2, square)
  if (thinned.isEmpty()) return thinned
  // Grown a little past where it was, so the parts that stay keep their own corners.
  const grown = BufferOp.bufferOp(thinned, metres / 2 + 0.5, square)
  return robust((a, b) => OverlayOp.intersection(a, b) as Geometry, shape, grown)
}

/** The footprint grown by `metres` in BC Albers, back in WGS84: what a read near the footprint asks for. */
export function grownFootprint(footprint: Shape, metres: number): Shape {
  return toLngLat(BufferOp.bufferOp(toAlbers(footprint), metres))
}

/**
 * The ground within `metres` of some lines and within `pointMetres` of some points, in WGS84,
 * simplified by a tenth of the margin: what the crossing read asks for streams along the roads it
 * found (`crossings/mappedRead.ts`). Simplifying inside the margin only ever asks for less than the
 * margin by that tenth, never for ground farther away.
 */
export function corridorAround(
  lines: Position[][],
  metres: number,
  points: Position[] = [],
  pointMetres = metres,
): Shape | null {
  const parts: Geometry[] = []
  for (const line of lines)
    if (line.length >= 2) parts.push(BufferOp.bufferOp(toAlbers({ type: 'LineString', coordinates: line }), metres))
  for (const [x, y] of points)
    parts.push(BufferOp.bufferOp(reader.read({ type: 'Point', coordinates: lngLatToAlbers(x, y) }), pointMetres))
  if (!parts.length) return null
  let joined: Geometry
  try {
    joined = UnaryUnionOp.union(factory.createGeometryCollection(parts))
  } catch {
    joined = UnaryUnionOp.union(GeometryPrecisionReducer.reduce(factory.createGeometryCollection(parts), coarse))
  }
  return toLngLat(TopologyPreservingSimplifier.simplify(joined, metres / 10) as Geometry)
}

/** The overlays the crossing read takes (`CrossingOverlay` in `crossings/mappedRead.ts`). */
export const crossingOverlay = { grow: grownFootprint, corridor: corridorAround }

/**
 * Each line's length in metres inside the footprint and within `metres` of it (inside included),
 * and the same for all of them joined, so a stretch two records share is counted once.
 */
export function linesNearFootprint(
  footprint: Shape,
  metres: number,
  lines: (LineString | MultiLineString)[],
): { each: { insideM: number; nearM: number }[]; insideM: number; nearM: number } {
  const base = toAlbers(footprint)
  const grown = BufferOp.bufferOp(base, metres)
  const geoms = lines.map((l) => toAlbers(l))
  const each = geoms.map((g) => ({ insideM: lengthWithin(g, base), nearM: lengthWithin(g, grown) }))
  if (geoms.length < 2) return { each, insideM: each[0]?.insideM ?? 0, nearM: each[0]?.nearM ?? 0 }
  const collection = factory.createGeometryCollection(geoms)
  let joined: Geometry
  try {
    joined = UnaryUnionOp.union(collection)
  } catch {
    joined = UnaryUnionOp.union(GeometryPrecisionReducer.reduce(collection, coarse))
  }
  return { each, insideM: lengthWithin(joined, base), nearM: lengthWithin(joined, grown) }
}

/** How many of each record's points lie within `metres` of the footprint (inside included), and inside it. */
export function pointsNearFootprint(
  footprint: Shape,
  metres: number,
  points: (Point | MultiPoint)[],
): { insideCount: number; nearCount: number }[] {
  const base = toAlbers(footprint)
  return points.map((p) => {
    let insideCount = 0
    let nearCount = 0
    for (const [x, y] of p.type === 'Point' ? [p.coordinates] : p.coordinates) {
      const distance = DistanceOp.distance(
        base,
        reader.read({ type: 'Point', coordinates: lngLatToAlbers(x, y) }),
      ) as number
      if (distance <= metres) nearCount++
      if (distance === 0) insideCount++
    }
    return { insideCount, nearCount }
  })
}

/** The three overlays the grazing review's lines and points take (`NearOverlay` in `grazingEvidence.ts`). */
export const nearFootprint = { grow: grownFootprint, lines: linesNearFootprint, points: pointsNearFootprint }

/** The part of `a` inside `b`, in WGS84, or `null` where they share no area. */
export function clipShape(a: Shape, b: Shape): Shape | null {
  const g = intersection(toAlbers(a), toAlbers(b))
  return g ? toLngLat(g) : null
}

/**
 * The area each item shares with each region, in hectares, `[region][item]`, each projected once;
 * 0 where they share none (touching along an edge is not sharing ground). Used for the ground read's
 * precedent (openings in an instrument), which leaves a sliver out (`SLIVER_HA`, `ground/record.ts`).
 */
export function overlapAreaMatrix(regions: Shape[], items: Shape[]): number[][] {
  const r = regions.map((s) => toAlbers(s))
  const it = items.map((s) => toAlbers(s))
  return r.map((region) =>
    it.map((item) =>
      region.getEnvelopeInternal().intersects(item.getEnvelopeInternal())
        ? area(intersection(region, item)) / SQ_M_PER_HA
        : 0,
    ),
  )
}

/** The overlays the ground read takes (`GroundOverlay` in `ground/groundRead.ts`). */
export const groundOverlay = {
  measure: overlapsWith,
  grow: grownFootprint,
  clip: clipShape,
  overlapHa: overlapAreaMatrix,
  lines: linesNearFootprint,
  points: pointsNearFootprint,
}

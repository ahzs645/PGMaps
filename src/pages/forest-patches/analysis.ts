import GeoJSONReader from 'jsts/org/locationtech/jts/io/GeoJSONReader.js'
import GeoJSONWriter from 'jsts/org/locationtech/jts/io/GeoJSONWriter.js'
import InteriorPoint from 'jsts/org/locationtech/jts/algorithm/InteriorPoint.js'
import IndexedPointInAreaLocator from 'jsts/org/locationtech/jts/algorithm/locate/IndexedPointInAreaLocator.js'
import Location from 'jsts/org/locationtech/jts/geom/Location.js'
import Envelope from 'jsts/org/locationtech/jts/geom/Envelope.js'
import GeometryFactory from 'jsts/org/locationtech/jts/geom/GeometryFactory.js'
import type Geometry from 'jsts/org/locationtech/jts/geom/Geometry.js'
import IsValidOp from 'jsts/org/locationtech/jts/operation/valid/IsValidOp.js'
import BufferOp from 'jsts/org/locationtech/jts/operation/buffer/BufferOp.js'
import RelateOp from 'jsts/org/locationtech/jts/operation/relate/RelateOp.js'
import UnaryUnionOp from 'jsts/org/locationtech/jts/operation/union/UnaryUnionOp.js'
import OverlayOp from 'jsts/org/locationtech/jts/operation/overlay/OverlayOp.js'
import type { Polygon, MultiPolygon, Feature } from 'geojson'
import { albersToLngLat, lngLatToAlbers } from '../dev-avast/projection'
import { boxIndex, outlinePrint, PatchWork } from './patchWork'
import {
  bins,
  order,
  parseProject,
  periodYears,
  scenarios,
  table,
  type Bin,
  type Project,
  type Scenario,
} from './project'

const factory = new GeometryFactory()
const reader = new GeoJSONReader(factory)
const writer = new GeoJSONWriter()
const areas = new WeakMap<Geometry, number>()
/** A shape is never changed once made, so it is measured once: one year after another asks for the same ones. */
const ha = (g: Geometry) => {
  let area = areas.get(g)
  if (area === undefined) areas.set(g, (area = g.getArea() / 10000))
  return area
}
function projectGeometry(
  g: Polygon | MultiPolygon,
  transform: (x: number, y: number) => [number, number],
): MultiPolygon {
  const polygons = g.type === 'Polygon' ? [g.coordinates] : g.coordinates
  return {
    type: 'MultiPolygon',
    coordinates: polygons.map((poly) => poly.map((ring) => ring.map(([x, y]) => transform(x, y)))),
  }
}
/** A boundary overlay can leave line and point contacts alongside polygons. Only draw the polygons. */
export function mapGeometry(shape: Geometry): MultiPolygon {
  const project = (g: GeoJSON.Geometry): MultiPolygon['coordinates'] => {
    if (g.type === 'GeometryCollection') return g.geometries.flatMap(project)
    if (g.type !== 'Polygon' && g.type !== 'MultiPolygon') return []
    return projectGeometry(g, albersToLngLat).coordinates
  }
  return { type: 'MultiPolygon', coordinates: project(writer.write(shape) as GeoJSON.Geometry) }
}

export type Patch = { shape: Geometry; youngHa: number; parts: Geometry[] }
export function sizeClass(hectares: number): Bin | null {
  // Suppress sub-square-centimetre projection noise at printed boundaries.
  const area = Math.round(hectares * 1e8) / 1e8
  const match = table.classLimitsHa.find(
    (limit) =>
      (limit.minInclusive === undefined || area >= limit.minInclusive) &&
      (limit.minExclusive === undefined || area > limit.minExclusive) &&
      (limit.maxInclusive === undefined || area <= limit.maxInclusive) &&
      (limit.maxExclusive === undefined || area < limit.maxExclusive),
  )
  return match ? (match.key as Bin) : null
}
function dissolve(parts: Geometry[]): Geometry {
  return UnaryUnionOp.union(factory.createGeometryCollection(parts))
}
// Connect transitively, including exact buffer contact. Carry original young hectares
// separately so that a bridge across older forest never adds to the denominator.
export type MergeEvent = {
  group: Patch[]
  edges: [Patch, Patch][]
  expanded: Geometry
  result: Patch
}

/** Shapes that reach each other through one another, each group and the groups in the order given. */
function* connected<T>(
  items: readonly T[],
  shapeOf: (item: T) => Geometry,
  limit: number,
  work: PatchWork,
): Generator<{ group: T[]; edges: [T, T][] }> {
  const shapes = items.map(shapeOf)
  const around = boxIndex(shapes, limit)
  const taken = new Set<number>()
  for (let seed = 0; seed < items.length; seed++) {
    if (taken.has(seed)) continue
    taken.add(seed)
    const members = [seed]
    const edges: [T, T][] = []
    for (const m of members)
      for (const c of around(m)) {
        if (taken.has(c) || !work.near(shapes[m], shapes[c], limit)) continue
        taken.add(c)
        edges.push([items[m], items[c]])
        members.push(c)
      }
    yield { group: members.map((m) => items[m]), edges }
  }
}

export function mergeStage(
  patches: Patch[],
  radius: number,
  joinDistance: number,
  observe?: (event: MergeEvent) => void,
  work = new PatchWork(),
): Patch[] {
  const merged: Patch[] = []
  for (const { group, edges } of connected(patches, (p) => p.shape, joinDistance + 1e-6, work)) {
    if (group.length === 1) {
      merged.push(group[0])
      continue
    }
    let expanded: Geometry | undefined
    const expand = () => (expanded ??= dissolve(group.map((p) => BufferOp.bufferOp(p.shape, radius))))
    const [shape] = work.step(
      'merge ' + radius,
      group.map((p) => p.shape),
      () => [BufferOp.bufferOp(expand(), -radius)],
    )
    if (!(shape.getArea() > 0)) throw new Error('A patch disappeared during buffering. Review the input geometry.')
    const result = { shape, parts: group.flatMap((p) => p.parts), youngHa: group.reduce((n, p) => n + p.youngHa, 0) }
    merged.push(result)
    if (observe) observe({ group, edges, expanded: expand(), result })
  }
  return merged
}
/** Only shapes that touch are unioned together: the rest cannot change each other. */
export function disjointPatches(shapes: Geometry[], work = new PatchWork()): Patch[] {
  return [...connected(shapes, (s) => s, 0, work)].flatMap(({ group }) =>
    work
      .step('union', group, () => {
        // An outline that touches no other is already its own patches.
        const disjoint = group.length > 1 ? dissolve(group) : group[0]
        return Array.from({ length: disjoint.getNumGeometries() }, (_, i) => disjoint.getGeometryN(i))
      })
      .map((shape) => ({ shape, youngHa: ha(shape), parts: [shape] })),
  )
}

function patchesAt(shapes: Geometry[], work: PatchWork) {
  let patches = disjointPatches(shapes, work)
  for (const stage of order.implementationPolicy.patchMergeStages) {
    const active: Patch[] = [],
      inactive: Patch[] = []
    for (const p of patches) {
      const area = Math.round(ha(p.shape) * 1e8) / 1e8
      const eligible = stage.upperInitialPatchHa != null ? area < stage.upperInitialPatchHa : area > stage.lowerPatchHa!
      if (eligible) active.push(p)
      else inactive.push(p)
    }
    patches = [...inactive, ...mergeStage(active, stage.bufferMetres, stage.joinDistanceMetres, undefined, work)]
  }
  return patches
}
export function readFootprint(geometry: Polygon | MultiPolygon, label: string): Geometry {
  const shape: Geometry = reader.read(projectGeometry(geometry, lngLatToAlbers))
  if (!IsValidOp.isValid(shape) || !(shape.getArea() > 0)) throw new Error('Invalid polygon topology in ' + label)
  return shape
}
export function prepareFootprints(project: Project, work = new PatchWork()) {
  return project.features.map((f) => {
    const shape = work.outline(f.geometry, () => readFootprint(f.geometry, f.properties.id))
    return { shape, id: f.properties.id, scenario: f.properties.scenario, year: f.properties.year }
  })
}
/** Match original young interiors. Shared edges and artificial bridges add no source records. */
export function patchFootprintIds(p: Patch, young: ReturnType<typeof prepareFootprints>, work = new PatchWork()) {
  const meets = (part: Geometry, shape: Geometry) => {
    if (!part.getEnvelopeInternal().intersects(shape.getEnvelopeInternal())) return false
    const known = work.once('meets', part, () => new Map<Geometry, boolean>())
    let answer = known.get(shape)
    if (answer === undefined) known.set(shape, (answer = interiorsMeet(part, shape, work)))
    return answer
  }
  return young.filter((f) => p.parts.some((part) => meets(part, f.shape))).map((f) => f.id)
}
/**
 * Whether two shapes share ground, not only an edge. A part joined of hundreds of openings is asked about each of
 * them, and comparing every corner of it each time took most of a whole unit's calculation. One point inside the
 * opening settles nearly all: only a boundary crossing, or a shape round the other, needs the full comparison.
 */
function interiorsMeet(part: Geometry, shape: Geometry, work: PatchWork) {
  const box = shape.getEnvelopeInternal()
  const locator = work.once('locator', part, () => new IndexedPointInAreaLocator(part))
  const inner = work.once('inner', shape, () => InteriorPoint.getInteriorPoint(shape))
  if (locator.locate(inner) === Location.INTERIOR) return true
  const onePiece = shape.getNumGeometries() === 1
  if (onePiece && !work.touches(part, shape)) {
    const pieces = Array.from({ length: part.getNumGeometries() }, (_, i) => part.getGeometryN(i))
    if (!pieces.some((piece) => box.covers(piece.getEnvelopeInternal()))) return false
  }
  return RelateOp.relate(part, shape).matches('T********')
}
// JSTS has both on every shape; its types leave them out.
const corners = (g: Geometry): number => (g as Geometry & { getNumPoints(): number }).getNumPoints()
const aCorner = (g: Geometry) => (g as Geometry & { getCoordinate(): unknown }).getCoordinate()

/** The piece of a large shape round a box, cut down by halves so the whole shape is only cut once or twice. */
function partsNear(whole: Geometry) {
  type Node = { shape: Geometry; box: Envelope; inner?: (Node | undefined)[] }
  const root: Node = { shape: whole, box: whole.getEnvelopeInternal() }
  return (box: Envelope): Geometry => {
    let node = root
    for (;;) {
      const { box: b } = node
      // Four corners, each 5/8 of a side, so a small box always fits one of them.
      const w = b.getWidth() * 0.625
      const h = b.getHeight() * 0.625
      if (Math.min(w, h) < LEAST_CUT_M || corners(node.shape) < 100) return node.shape
      node.inner ??= []
      const at = [0, 1, 2, 3].findIndex((i) => corner(b, w, h, i).covers(box))
      if (at < 0) return node.shape
      const part = corner(b, w, h, at)
      node = node.inner[at] ??= { box: part, shape: OverlayOp.intersection(node.shape, factory.toGeometry(part)) }
    }
  }
}
const LEAST_CUT_M = 1000
const corner = (b: Envelope, w: number, h: number, i: number) => {
  const x = i % 2 ? b.getMaxX() - w : b.getMinX()
  const y = i > 1 ? b.getMaxY() - h : b.getMinY()
  return new Envelope(x, x + w, y, y + h)
}

/** Count each original part once, even when several stages bridge other ground. */
export function patchCounter(project: Project, work = new PatchWork()) {
  const unit = project.countWithin
  const within: Geometry | null = unit
    ? work.outline(unit, () => reader.read(projectGeometry(unit, lngLatToAlbers)))
    : null
  const print = unit ? outlinePrint(unit) : ''
  const locator = within && work.once('locator', within, () => new IndexedPointInAreaLocator(within))
  const near = within && work.once('near', within, () => partsNear(within))
  // A disjoint part can contribute to both methods and the change layer.
  // Reuse its exact intersection even when each method groups it differently.
  const inside = (part: Geometry) => {
    if (!within) return part
    // The unit's own mark goes in the purpose: one part is asked about in one unit after another.
    return work.once('inside ' + print, part, () => {
      const box = part.getEnvelopeInternal()
      if (!box.intersects(within.getEnvelopeInternal())) return null
      if (!work.touches(within, part)) {
        // No boundary meets: the part is wholly in or wholly out, unless it surrounds a piece of the unit.
        if (locator!.locate(aCorner(part)) !== Location.EXTERIOR) return part
        const pieces = Array.from({ length: within.getNumGeometries() }, (_, i) => within.getGeometryN(i))
        if (!pieces.some((g) => box.covers(g.getEnvelopeInternal()))) return null
      }
      return OverlayOp.intersection(part, near!(box))
    })
  }
  const count = (patch: Patch) =>
    !within
      ? patch.youngHa
      : patch.parts.reduce((sum, part) => {
          const piece = inside(part)
          return piece ? sum + ha(piece) : sum
        }, 0)
  return { count, inside }
}

// Each perturbation uses the same age filter, union, staged merges and area denominator as the map.
/**
 * Give the schedules of one plan the same `work`, and what they share is worked out once: its shapes,
 * the groups they form and the share of each inside the unit.
 */
export function periodCalculator(
  input: Project,
  selectedYear: number,
  selectedScenario: Scenario,
  work = new PatchWork(),
) {
  const project = parseProject(input)
  if (!project.district || !project.ndu)
    throw Error('Select a historic district and sub-unit for Prince George patch analysis.')
  if (!periodYears(project.startYear).includes(selectedYear) || !scenarios.includes(selectedScenario))
    throw Error('Invalid projection period or schedule.')
  const inputs = prepareFootprints(project, work)
  // With a reporting unit, patches are built from every footprint (inside and beyond it) and counted inside.
  const within = project.countWithin
  const { count: youngInside } = patchCounter(project, work)
  const target = table.targets.find((t) => t.ndu === project.ndu)!.percent
  const [minAge, maxAge] = order.implementationPolicy.youngForestAgeYearsInclusive
  const cache = new Map<string, Patch[]>()
  return (year: number, scenario: Scenario, override?: { id: string; year: number }, map?: Feature<MultiPolygon>[]) => {
    const young = inputs.filter((f) => {
      const age = year - (override?.id === f.id ? override.year : f.year)
      return (f.scenario === 'reference' || f.scenario === scenario) && age >= minAge && age <= maxAge
    })
    const key = JSON.stringify(young.map((f) => f.id))
    let patches = cache.get(key)
    if (!patches) {
      const shapes = young.map((f) => f.shape)
      patches = work.recent('patches', shapes, () => patchesAt(shapes, work))
      // A field comparison can generate many distinct landscapes. Bound the retained JSTS geometry.
      if (cache.size >= 33) cache.delete(cache.keys().next().value!)
      cache.set(key, patches)
    }
    const areaByBin = Object.fromEntries(bins.map((k) => [k, 0])) as Record<Bin, number>
    let totalHa = 0,
      unclassifiedHa = 0,
      counted = 0
    for (const p of patches) {
      const sizeHa = ha(p.shape),
        bin = sizeClass(sizeHa)
      // A patch is classed by its whole size; with a reporting unit only its young area inside counts.
      const countedHa = youngInside(p)
      if (within && !(countedHa > 0)) continue
      counted++
      totalHa += countedHa
      if (bin) areaByBin[bin] += countedHa
      else unclassifiedHa += countedHa
      if (map) {
        const footprintIds = patchFootprintIds(p, young, work)
        map.push({
          type: 'Feature',
          geometry: mapGeometry(p.shape),
          properties: { id: map.length + 1, bin, sizeHa, youngHa: countedHa, footprintIds },
        })
      }
    }
    const classes = bins.map((bin) => {
      const percent = totalHa > 0 ? (100 * areaByBin[bin]) / totalHa : null
      return {
        bin,
        ha: areaByBin[bin],
        percent,
        target: target[bin],
        gapPoints: percent === null ? null : percent - target[bin],
      }
    })
    return { scenario, year, totalHa, unclassifiedHa, patches: counted, classes }
  }
}
export function analyze(project: Project, selectedYear: number, selectedScenario: Scenario) {
  const period = periodCalculator(project, selectedYear, selectedScenario)
  const features: Feature<MultiPolygon>[] = []
  const timeline = scenarios.flatMap((scenario) =>
    periodYears(project.startYear).map((year) =>
      period(year, scenario, undefined, year === selectedYear && scenario === selectedScenario ? features : undefined),
    ),
  )
  return { timeline, patchMap: { type: 'FeatureCollection' as const, features } }
}
export type Analysis = ReturnType<typeof analyze>
export type Period = Analysis['timeline'][number]

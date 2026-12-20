import GeoJSONReader from 'jsts/org/locationtech/jts/io/GeoJSONReader.js'
import GeoJSONWriter from 'jsts/org/locationtech/jts/io/GeoJSONWriter.js'
import GeometryFactory from 'jsts/org/locationtech/jts/geom/GeometryFactory.js'
import type Geometry from 'jsts/org/locationtech/jts/geom/Geometry.js'
import IsValidOp from 'jsts/org/locationtech/jts/operation/valid/IsValidOp.js'
import BufferOp from 'jsts/org/locationtech/jts/operation/buffer/BufferOp.js'
import RelateOp from 'jsts/org/locationtech/jts/operation/relate/RelateOp.js'
import IndexedFacetDistance from 'jsts/org/locationtech/jts/operation/distance/IndexedFacetDistance.js'
import UnaryUnionOp from 'jsts/org/locationtech/jts/operation/union/UnaryUnionOp.js'
import OverlayOp from 'jsts/org/locationtech/jts/operation/overlay/OverlayOp.js'
import type { Polygon, MultiPolygon, Feature } from 'geojson'
import { albersToLngLat, lngLatToAlbers } from '../dev-avast/projection'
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
const ha = (g: Geometry) => g.getArea() / 10000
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

export function mergeStage(
  patches: Patch[],
  radius: number,
  joinDistance: number,
  observe?: (event: MergeEvent) => void,
): Patch[] {
  const limit = joinDistance + 1e-6
  const remaining = new Set(patches)
  const merged: Patch[] = []
  for (const seed of remaining) {
    remaining.delete(seed)
    const group = [seed]
    const edges: [Patch, Patch][] = []
    for (const member of group) {
      const bounds = member.shape.getEnvelopeInternal()
      for (const candidate of remaining) {
        if (bounds.distance(candidate.shape.getEnvelopeInternal()) > limit) continue
        // Compare nearby boundary segments only. A buffered patch can surround
        // another patch without their edges touching, so check interiors too.
        if (
          IndexedFacetDistance.isWithinDistance(member.shape, candidate.shape, limit) ||
          RelateOp.intersects(member.shape, candidate.shape)
        ) {
          remaining.delete(candidate)
          if (observe) edges.push([member, candidate])
          group.push(candidate)
        }
      }
    }
    if (group.length === 1) merged.push(seed)
    else {
      const expanded = dissolve(group.map((p) => BufferOp.bufferOp(p.shape, radius)))
      const shape = BufferOp.bufferOp(expanded, -radius)
      if (!(shape.getArea() > 0)) throw new Error('A patch disappeared during buffering. Review the input geometry.')
      const result = { shape, parts: group.flatMap((p) => p.parts), youngHa: group.reduce((n, p) => n + p.youngHa, 0) }
      merged.push(result)
      observe?.({ group, edges, expanded, result })
    }
  }
  return merged
}
export function disjointPatches(shapes: Geometry[]): Patch[] {
  if (!shapes.length) return []
  const disjoint = dissolve(shapes)
  return Array.from({ length: disjoint.getNumGeometries() }, (_, i) => {
    const shape = disjoint.getGeometryN(i)
    return { shape, youngHa: ha(shape), parts: [shape] }
  })
}

function patchesAt(shapes: Geometry[]) {
  let patches = disjointPatches(shapes)
  for (const stage of order.implementationPolicy.patchMergeStages) {
    const active: Patch[] = [],
      inactive: Patch[] = []
    for (const p of patches) {
      const area = Math.round(ha(p.shape) * 1e8) / 1e8
      const eligible = stage.upperInitialPatchHa != null ? area < stage.upperInitialPatchHa : area > stage.lowerPatchHa!
      if (eligible) active.push(p)
      else inactive.push(p)
    }
    patches = [...inactive, ...mergeStage(active, stage.bufferMetres, stage.joinDistanceMetres)]
  }
  return patches
}
export function readFootprint(geometry: Polygon | MultiPolygon, label: string): Geometry {
  const shape: Geometry = reader.read(projectGeometry(geometry, lngLatToAlbers))
  if (!IsValidOp.isValid(shape) || !(shape.getArea() > 0)) throw new Error('Invalid polygon topology in ' + label)
  return shape
}
export function prepareFootprints(project: Project) {
  return project.features.map((f) => {
    const shape = readFootprint(f.geometry, f.properties.id)
    return { shape, id: f.properties.id, scenario: f.properties.scenario, year: f.properties.year }
  })
}
/** Match original young interiors. Shared edges and artificial bridges add no source records. */
export function patchFootprintIds(p: Patch, young: ReturnType<typeof prepareFootprints>) {
  return young
    .filter((f) =>
      p.parts.some(
        (part) =>
          part.getEnvelopeInternal().intersects(f.shape.getEnvelopeInternal()) &&
          RelateOp.relate(part, f.shape).matches('T********'),
      ),
    )
    .map((f) => f.id)
}
/** Count each original part once, even when several stages bridge other ground. */
export function patchCounter(project: Project) {
  const within: Geometry | null = project.countWithin
    ? reader.read(projectGeometry(project.countWithin, lngLatToAlbers))
    : null
  // A disjoint part can contribute to both methods and the change layer.
  // Reuse its exact intersection even when each method groups it differently.
  const clips = new WeakMap<Geometry, Geometry | null>()
  const inside = (part: Geometry) => {
    if (!within) return part
    const saved = clips.get(part)
    if (saved !== undefined) return saved
    const piece = part.getEnvelopeInternal().intersects(within.getEnvelopeInternal())
      ? OverlayOp.intersection(part, within)
      : null
    clips.set(part, piece)
    return piece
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
export function periodCalculator(input: Project, selectedYear: number, selectedScenario: Scenario) {
  const project = parseProject(input)
  if (!project.district || !project.ndu)
    throw Error('Select a historic district and sub-unit for Prince George patch analysis.')
  if (!periodYears(project.startYear).includes(selectedYear) || !scenarios.includes(selectedScenario))
    throw Error('Invalid projection period or schedule.')
  const inputs = prepareFootprints(project)
  // With a reporting unit, patches are built from every footprint (inside and beyond it) and counted inside.
  const within = project.countWithin
  const { count: youngInside } = patchCounter(project)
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
      patches = patchesAt(young.map((f) => f.shape))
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
        const footprintIds = patchFootprintIds(p, young)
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

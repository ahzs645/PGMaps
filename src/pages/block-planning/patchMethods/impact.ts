import GeometryFactory from 'jsts/org/locationtech/jts/geom/GeometryFactory.js'
import type Geometry from 'jsts/org/locationtech/jts/geom/Geometry.js'
import IndexedFacetDistance from 'jsts/org/locationtech/jts/operation/distance/IndexedFacetDistance.js'
import RelateOp from 'jsts/org/locationtech/jts/operation/relate/RelateOp.js'
import BufferOp from 'jsts/org/locationtech/jts/operation/buffer/BufferOp.js'
import OverlayOp from 'jsts/org/locationtech/jts/operation/overlay/OverlayOp.js'
import GeoJSONReader from 'jsts/org/locationtech/jts/io/GeoJSONReader.js'
import { albersToLngLat } from '@/lib/geo/bcAlbers'
import {
  mapGeometry,
  patchFootprintIds,
  type MergeEvent,
  type Patch,
  type prepareFootprints,
} from '../../forest-patches/analysis'
import type { MethodFeature } from './compare'

type Inputs = ReturnType<typeof prepareFootprints>
const overlaps = (a: Geometry, b: Geometry) =>
  a.getEnvelopeInternal().intersects(b.getEnvelopeInternal()) && RelateOp.relate(a, b).matches('T********')

/** Adding a footprint can connect an existing union part to other parts but can
 * never split it. Find its final owner using original ground, never a bridge. */
export function impactChanges(
  previous: Map<Geometry, number>,
  final: Map<Geometry, number>,
  inside: (part: Geometry) => Geometry | null,
  young: Inputs,
) {
  const pieces: MethodFeature[] = []
  const targets = [...final.keys()]
  for (const [part, from] of previous) {
    const clipped = inside(part)
    if (!clipped || !clipped.getArea()) continue
    const owner = final.has(part) ? part : targets.find((p) => overlaps(part, p))
    if (!owner) throw Error('An existing young area could not be matched to the proposal.')
    const band = final.get(owner)!
    if (band === from) continue
    const ha = clipped.getArea() / 10000
    pieces.push({
      type: 'Feature',
      geometry: mapGeometry(clipped),
      properties: {
        id: pieces.length + 1,
        from,
        band,
        ha,
        whole: ha,
        ids: patchFootprintIds({ shape: clipped, parts: [clipped], youngHa: ha }, young),
      },
    })
  }
  return pieces
}

type Step = MergeEvent & { stage: number; radius: number }
function separation(a: Geometry, b: Geometry) {
  const [p, q] = IndexedFacetDistance.nearestPoints(a, b)
  const gap = RelateOp.intersects(a, b) ? 0 : Math.hypot(p.x - q.x, p.y - q.y)
  return {
    gap,
    line: { type: 'LineString' as const, coordinates: [albersToLngLat(p.x, p.y), albersToLngLat(q.x, q.y)] },
  }
}

/** Only retain map geometry for the selected block's components. Each edge
 * records how a member entered its group, not every possible pair of members. */
export function explainImpact(
  id: string,
  young: Inputs,
  initial: Patch[],
  final: Patch[],
  steps: Step[],
  count: (p: Patch) => number,
) {
  const block = young.find((p) => p.id === id)
  if (!block) return null
  const selected = final.filter((p) => p.parts.some((part) => overlaps(part, block.shape)))
  const parts = new Set(selected.flatMap((p) => p.parts))
  const ids = (p: Patch) => patchFootprintIds(p, young)
  const links = steps
    .filter((s) => parts.has(s.result.parts[0]))
    .map((s) => ({
      stage: s.stage,
      radius: s.radius,
      buffered: mapGeometry(s.expanded),
      outline: mapGeometry(s.result.shape),
      expandedHa: s.expanded.getArea() / 10000,
      outlineHa: s.result.shape.getArea() / 10000,
      youngHa: s.result.youngHa,
      edges: s.edges.map(([a, b]) => ({
        a: ids(a),
        b: ids(b),
        ...separation(a.shape, b.shape),
      })),
    }))
  const originals = initial.filter((p) => parts.has(p.parts[0]))
  const connected = originals.filter((p) => overlaps(p.shape, block.shape))
  const direct = new Set(connected.flatMap(ids))
  let nearest: { ids: string[]; ha: number; gap: number; line: ReturnType<typeof separation>['line'] } | undefined
  for (const candidate of initial) {
    if (connected.includes(candidate)) continue
    if (nearest && candidate.shape.getEnvelopeInternal().distance(block.shape.getEnvelopeInternal()) > nearest.gap)
      continue
    const distance = separation(block.shape, candidate.shape)
    if (!nearest || distance.gap < nearest.gap) nearest = { ids: ids(candidate), ha: candidate.youngHa, ...distance }
  }
  return {
    links,
    nearest,
    shared: [...direct].filter((i) => i !== id),
    originals: originals.map((p) => mapGeometry(p.shape)),
    members: selected.map((p) => ({
      ids: ids(p),
      countedHa: count(p),
      outlineHa: p.shape.getArea() / 10000,
      youngHa: p.youngHa,
    })),
  }
}

/** An explicit, fixed local window for a geometry sensitivity check. No cover
 * data are inferred. The same rectangle surrounds every alternative shape. */
export function remainingGround(box: [number, number, number, number], edge: number, parts: Patch[]) {
  const [x, y, X, Y] = box
  const window = new GeoJSONReader(new GeometryFactory()).read({
    type: 'Polygon',
    coordinates: [
      [
        [x, y],
        [X, y],
        [X, Y],
        [x, Y],
        [x, y],
      ],
    ],
  })
  let ground: Geometry = window
  for (const p of parts) {
    if (!ground.getArea()) break
    if (window.getEnvelopeInternal().distance(p.shape.getEnvelopeInternal()) > edge) continue
    ground = OverlayOp.difference(ground, edge ? BufferOp.bufferOp(p.shape, edge, 16) : p.shape)
  }
  return {
    ha: ground.getArea() / 10000,
    pieces: !ground.getArea() ? 0 : ground.getNumGeometries(),
    geometry: mapGeometry(ground),
    window: mapGeometry(window),
  }
}

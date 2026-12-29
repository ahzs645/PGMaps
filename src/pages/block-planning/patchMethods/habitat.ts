import GeometryFactory from 'jsts/org/locationtech/jts/geom/GeometryFactory.js'
import type Geometry from 'jsts/org/locationtech/jts/geom/Geometry.js'
import type Polygon from 'jsts/org/locationtech/jts/geom/Polygon.js'
import BufferOp from 'jsts/org/locationtech/jts/operation/buffer/BufferOp.js'
import OverlayOp from 'jsts/org/locationtech/jts/operation/overlay/OverlayOp.js'
import GeoJSONReader from 'jsts/org/locationtech/jts/io/GeoJSONReader.js'
import { disjointPatches, mapGeometry, readFootprint, type Patch } from '../../forest-patches/analysis'
import type { Shape } from '../plan'

export type Habitat = { name: string; areas: Shape[]; protect: boolean }
const factory = new GeometryFactory()
const ha = (g: Geometry) => g.getArea() / 10000

// Discard line/point contacts from a mask intersection before the next overlay.
function polygonal(shape: Geometry) {
  if (!shape.isGeometryCollection()) return shape.getArea() ? shape : factory.createPolygon()
  const polygons: Geometry[] = []
  for (let i = 0; i < shape.getNumGeometries(); i++) {
    const part = shape.getGeometryN(i)
    if (part.getArea()) polygons.push(part)
  }
  return factory.createMultiPolygon(polygons)
}

/** Compare identical local windows with and without the selected block. Buffer
 * original openings on both sides of the boundary. No edge penalty is applied
 * to an artificial window, a habitat mask or the planner's reporting unit. */
export function habitatComparison(
  box: [number, number, number, number],
  edge: number,
  first: Patch[],
  second: Patch[],
  block?: Geometry,
  habitat?: Habitat,
) {
  const [x, y, X, Y] = box
  const window: Geometry = new GeoJSONReader(factory).read({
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
  const mask = habitat
    ? factory.createMultiPolygon(
        disjointPatches(habitat.areas.map((a, i) => readFootprint(a, 'habitat area ' + (i + 1)))).map((p) => p.shape),
      )
    : null
  const study: Geometry = mask ? polygonal(OverlayOp.intersection(window, mask)) : window
  if (!study.getArea())
    throw Error('No mapped habitat intersects the block study window. Choose another layer or the whole window.')

  // A retained island is an explicit what-if. Cut it out of this block only.
  // A different opening over the same ground still counts.
  const withinBlock = block && mask ? OverlayOp.intersection(block, mask).getArea() / 10000 : null
  if (mask && habitat?.protect && block && withinBlock) {
    const cut = OverlayOp.difference(block, mask)
    second = cut.getArea() ? disjointPatches([...first.map((p) => p.shape), cut]) : first
  }

  function measure(parts: Patch[]) {
    let available = study
    let core = study
    const openings = parts.filter((p) => window.getEnvelopeInternal().distance(p.shape.getEnvelopeInternal()) <= edge)
    for (const { shape } of openings) {
      if (available.getArea()) available = OverlayOp.difference(available, shape)
      if (edge && core.getArea()) core = OverlayOp.difference(core, BufferOp.bufferOp(shape, edge, 16))
    }
    if (!edge) core = available
    // Dissolving first removes all shared edges. Intersect the actual opening
    // boundaries with land outside the openings, so clipped sides never add length.
    const edgeM = available.getArea()
      ? openings.reduce(
          (n, { shape }) =>
            n +
            OverlayOp.intersection(
              (shape as Geometry & Pick<Polygon, 'getBoundary'>).getBoundary(),
              available,
            ).getLength(),
          0,
        )
      : 0
    return {
      ha: ha(core),
      pieces: core.getArea() ? core.getNumGeometries() : 0,
      edgeM,
      openingHa: Math.max(0, ha(study) - ha(available)),
      edgeHa: Math.max(0, ha(available) - ha(core)),
      geometry: mapGeometry(core),
      fringe: edge ? mapGeometry(OverlayOp.difference(available, core)) : undefined,
    }
  }
  const before = measure(first)
  return {
    before,
    after: first === second ? before : measure(second),
    window: mapGeometry(window),
    study: mask ? mapGeometry(study) : undefined,
    studyHa: ha(study),
    windowHa: ha(window),
    blockHa: block ? ha(block) : null,
    withinBlock,
  }
}

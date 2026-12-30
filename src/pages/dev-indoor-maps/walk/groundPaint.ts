/**
 * What lies on the roads and walks of the first-person view: the lines painted in the lots, the pavers and old
 * concrete, and the joints of the sidewalks. The map draws them over its flat ground. Here the ground is cut along
 * them, so that nothing flickers at eye level. No DOM.
 */
import { hatchLines, readCampusSite, siteToMap } from '../campusSite'
import { groundLines, type GroundShapes, type Paving } from '../groundLines'
import type { XY } from '../solids'
import type { GroundShape } from './cutGround'

/** Metres across a painted line, and across the joint of two slabs, which at eye level needs somewhat more than it has. */
const PAINT = 0.1
const JOINT = 0.025

/** A line as thin shapes, one for each of its pieces. */
function* ribbon(line: readonly XY[], wide: number): Generator<XY[]> {
  for (let i = 1; i < line.length; i++) {
    const [[ax, ay], [bx, by]] = [line[i - 1], line[i]]
    const run = Math.hypot(bx - ax, by - ay)
    if (run < 0.02) continue
    const [ox, oy] = [((ay - by) / run) * (wide / 2), ((bx - ax) / run) * (wide / 2)]
    yield [[ax + ox, ay + oy], [bx + ox, by + oy], [bx - ox, by - oy], [ax - ox, ay - oy], [ax + ox, ay + oy]] // prettier-ignore
  }
}
type Named = GeoJSON.Feature<GeoJSON.Geometry, { kind: string; name?: string; turn?: number; wide?: number }>
const ringsOf = (shape: GeoJSON.Geometry) =>
  shape.type === 'Polygon' ? [shape.coordinates] : shape.type === 'MultiPolygon' ? shape.coordinates : []
const linesOf = (shape: GeoJSON.Geometry) =>
  shape.type === 'LineString' ? [shape.coordinates] : shape.type === 'MultiLineString' ? shape.coordinates : []

/** `at` is the campus's metres of a longitude and latitude. */
export function groundPaint(shapes: GroundShapes, paving: Paving, site: unknown, at: (place: readonly number[]) => XY) {
  const out: GroundShape[] = []
  const draw = (kind: string, line: readonly XY[], wide: number) => {
    for (const ring of ribbon(line, wide)) out.push({ kind, rings: [ring] })
  }
  const lay = (kind: string, shape: GeoJSON.Geometry) => {
    for (const rings of ringsOf(shape)) out.push({ kind, rings: rings.map((ring) => ring.map(at)) })
  }
  for (const { properties, geometry } of shapes.features as Named[]) {
    const { surface } = paving.shapes[properties.name ?? ''] ?? {}
    if (surface === 'brick' || surface === 'asphalt') lay(surface, geometry)
  }
  for (const { properties, geometry } of paving.features as Named[]) {
    const { kind, turn = 0, wide = 0.02 } = properties
    if (kind === 'pavers') lay(kind + turn, geometry)
    else if (kind === 'old' || kind === 'stone' || kind === 'chips') lay(kind, geometry)
    else if (kind === 'centre') linesOf(geometry).forEach((line) => draw('yellow', line.map(at), PAINT))
    else if (kind === 'band' || kind === 'joint')
      for (const line of linesOf(geometry)) draw(kind === 'band' ? kind : 'joint', line.map(at), Math.max(wide, JOINT))
  }
  for (const { properties, geometry } of groundLines(shapes, paving).features)
    if (properties.kind === 'joint') for (const line of geometry.coordinates) draw('joint', line.map(at), JOINT)
  const plan = readCampusSite(site)
  for (const { lines, hatched, yellow } of plan.lots) {
    const paint = (kind: string, drawn: readonly (readonly XY[])[]) => {
      for (const line of drawn)
        draw(
          kind,
          line.map((point) => at(siteToMap(plan, point))),
          PAINT,
        )
    }
    paint('white', lines)
    hatched.forEach((patch, i) => paint(yellow.includes(i) ? 'yellow' : 'white', hatchLines(patch)))
  }
  return out
}

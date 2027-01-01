import { pointInRings } from '@/lib/geo/pointInRing'

/**
 * The fine lines of the ground in "Real materials" that follow from its shapes: the joints across the concrete
 * sidewalks, and where grass meets a walk and creeps over its edge. A picture that repeats cannot turn with each walk,
 * so these are drawn as lines. What was traced from photographs is in `campus-paving.json`. No DOM.
 */
export type XY = [number, number]
export type GroundShapes = GeoJSON.FeatureCollection<
  GeoJSON.Polygon | GeoJSON.MultiPolygon,
  { kind: string; name?: string }
>
/** What was traced: `campus-paving.json`. */
export type Paving = GeoJSON.FeatureCollection<
  GeoJSON.Polygon | GeoJSON.MultiPolygon | GeoJSON.LineString | GeoJSON.MultiLineString,
  { kind: string }
> & { shapes: Record<string, { surface?: string }> }
export type Slabs = GeoJSON.FeatureCollection<GeoJSON.MultiPolygon | GeoJSON.MultiLineString, { kind: string }>
export type GroundLines = GeoJSON.FeatureCollection<GeoJSON.MultiLineString, { kind: 'joint' | 'verge' }>

/** Metres from one joint to the next, as measured by eye in street photos. */
const JOINT = 1.5
/** A walk wider than this has no rows of panels across it, and one wider than `TWO_ROWS` a joint along its middle too. */
const WIDEST = 6.5
const TWO_ROWS = 3.4
/** Boards and steps have no joints of concrete. */
const NOT_CONCRETE = /bridge|steps/
/** Metres outside a walk where its neighbour is looked up. A smaller gap between two shapes is no grass. */
const OUTSIDE = 0.4
const EAST = 111320 * Math.cos((53.8925 * Math.PI) / 180)
const NORTH = 111250
/** A place on the map in metres, near enough over one campus, and back. */
export const onGround = ([lng, lat]: number[]): XY => [lng * EAST, lat * NORTH]
export const onMap = ([x, y]: XY): XY => [x / EAST, y / NORTH]

const area = (ring: XY[]) =>
  ring.reduce((sum, [ax, ay], i) => {
    const [bx, by] = ring[(i + 1) % ring.length]
    return sum + (ax * by - bx * ay) / 2
  }, 0)
const holds = (rings: XY[][], x: number, y: number) => {
  return pointInRings(x, y, rings)
}

/** Straight across the walk from one side to the other, wherever its two sides run together. */
function joints(rings: XY[][]): XY[][] {
  const out: XY[][] = []
  // Every side as where it starts and how far it goes, in one row of numbers.
  const sides = Float64Array.from(
    rings.flatMap((ring) => ring.slice(1).flatMap(([x, y], i) => [...ring[i], x - ring[i][0], y - ring[i][1]])),
  )
  rings.forEach((ring, r) => {
    // The way round that has the walk on its left.
    const way = area(ring) > 0 === (r === 0) ? 1 : -1
    let next = JOINT / 2
    for (let i = 1; i < ring.length; i++) {
      const [ax, ay] = ring[i - 1]
      const [bx, by] = ring[i]
      const run = Math.hypot(bx - ax, by - ay)
      const [ux, uy] = [((bx - ax) * way) / run, ((by - ay) * way) / run]
      // The other side runs back, so only one of the two starts a joint.
      if (run && 0.92 * ux + 0.38 * uy > 0)
        for (let s = next; s < run; s += JOINT) {
          const [x, y] = [ax + ux * way * s, ay + uy * way * s]
          let across = Infinity
          let level = 0
          for (let k = 0; k < sides.length; k += 4) {
            const cx = sides[k] - x
            const cy = sides[k + 1] - y
            const ex = sides[k + 2]
            const ey = sides[k + 3]
            const turn = -uy * ey - ux * ex
            if (!turn) continue
            const d = (cx * ey - cy * ex) / turn
            const t = (cx * ux + cy * uy) / turn
            if (d > 0.05 && d < across && t >= 0 && t <= 1) {
              across = d
              level = Math.abs(ex * ux + ey * uy) / Math.hypot(ex, ey)
            }
          }
          if (across <= 1 || across >= WIDEST || level <= 0.9) continue
          out.push([[x, y], [x - uy * across, y + ux * across]]) // prettier-ignore
          if (across < TWO_ROWS) continue
          const [mx, my] = [x - (uy * across) / 2, y + (ux * across) / 2]
          const half = JOINT / 2
          out.push([[mx - ux * half, my - uy * half], [mx + ux * half, my + uy * half]]) // prettier-ignore
        }
      next = (((next - run) % JOINT) + JOINT) % JOINT
    }
  })
  return out
}

/** Goes over the sides of the paved shapes and keeps those that lie on grass, as runs of places. */
function verges(shapes: GroundShapes, holdsPaving: (x: number, y: number) => boolean): XY[][] {
  const out: XY[][] = []
  for (const { properties, geometry } of shapes.features) {
    if (properties.kind !== 'walk' && properties.kind !== 'plaza') continue
    for (const part of geometry.type === 'Polygon' ? [geometry.coordinates] : geometry.coordinates)
      part.forEach((places, r) => {
        const ring = places.map(onGround)
        const way = area(ring) > 0 === (r === 0) ? 1 : -1
        let run: XY[] = []
        const stop = () => {
          if (run.length > 1) out.push(run)
          run = []
        }
        for (let i = 1; i < ring.length; i++) {
          const [ax, ay] = ring[i - 1]
          const [dx, dy] = [ring[i][0] - ax, ring[i][1] - ay]
          const long = Math.hypot(dx, dy)
          const pieces = Math.ceil(long / 2)
          for (let k = 0; k < pieces; k++) {
            const t = (k + 0.5) / pieces
            // Somewhat outside the middle of the piece.
            const out = (OUTSIDE * way) / long
            if (holdsPaving(ax + dx * t + dy * out, ay + dy * t - dx * out)) stop()
            else {
              if (!run.length) run.push([ax + (dx * k) / pieces, ay + (dy * k) / pieces])
              run.push([ax + (dx * (k + 1)) / pieces, ay + (dy * (k + 1)) / pieces])
            }
          }
        }
        stop()
      })
  }
  return out
}

/** Tells quickly whether a place is in any of the shapes. */
function finder(shapes: GroundShapes | Paving | Slabs, wanted: (kind: string) => boolean) {
  const parts = [...shapes.features]
    .flatMap(({ properties, geometry }) => {
      if (!wanted(properties.kind)) return []
      if (geometry.type === 'Polygon') return [geometry.coordinates]
      return geometry.type === 'MultiPolygon' ? geometry.coordinates : []
    })
    .map((part) => {
      const rings = part.map((ring) => ring.map(onGround))
      const [xs, ys] = [0, 1].map((k) => rings[0].map((place) => place[k]))
      return { rings, box: [Math.min(...xs), Math.min(...ys), Math.max(...xs), Math.max(...ys)] }
    })
  // Asked tens of thousands of times, and nearly every shape is ruled out by its box: all boxes in one row of numbers.
  const boxes = Float64Array.from(parts.flatMap(({ box }) => box))
  return (x: number, y: number) => {
    for (let i = 0, k = 0; i < parts.length; i++, k += 4)
      if (x > boxes[k] && x < boxes[k + 2] && y > boxes[k + 1] && y < boxes[k + 3] && holds(parts[i].rings, x, y))
        return true
    return false
  }
}

/** What is left of a joint where a sloped slab, which has joints of its own, lies over a part of it. */
function besides([a, b]: XY[], covers: (x: number, y: number) => boolean): XY[][] {
  const steps = Math.ceil(Math.hypot(b[0] - a[0], b[1] - a[1]) / 0.1)
  const at = (k: number): XY => [a[0] + ((b[0] - a[0]) * k) / steps, a[1] + ((b[1] - a[1]) * k) / steps]
  const out: XY[][] = []
  let from = -1
  for (let k = 0; k <= steps; k++) {
    const free = k < steps && !covers(...at(k + 0.5))
    if (free && from < 0) from = k
    // What is shorter than this is a speck.
    if (!free && from >= 0 && k - from > 2) out.push([at(from), at(k)])
    if (!free) from = -1
  }
  return out
}

/**
 * `paving` is what is known of the ground's material (`campus-paving.json`). Its pavers have no joints of concrete.
 * `slabs` are the pieces of walk that slope down to the road (`curbGround.ts`).
 */
export function groundLines(shapes: GroundShapes, paving?: Paving, slabs?: Slabs): GroundLines {
  const lines: Record<'joint' | 'verge', XY[][]> = { joint: [], verge: [] }
  const laid = paving && finder(paving, (kind) => ['pavers', 'old', 'stone'].includes(kind))
  for (const { id, properties, geometry } of shapes.features) {
    if (properties.kind !== 'walk' || NOT_CONCRETE.test(String(id))) continue
    if (paving?.shapes[properties.name ?? '']?.surface) continue
    for (const part of geometry.type === 'Polygon' ? [geometry.coordinates] : geometry.coordinates)
      lines.joint.push(...joints(part.map((ring) => ring.map(onGround))))
  }
  if (laid) lines.joint = lines.joint.filter(([[ax, ay], [bx, by]]) => !laid((ax + bx) / 2, (ay + by) / 2))
  if (slabs) {
    const covers = finder(slabs, (kind) => kind === 'ramp')
    lines.joint = lines.joint.flatMap((joint) => besides(joint, covers))
  }
  lines.verge = verges(
    shapes,
    finder(shapes, (kind) => ['road', 'parking', 'walk', 'plaza', 'gravel', 'track'].includes(kind)),
  )
  return {
    type: 'FeatureCollection',
    features: (['joint', 'verge'] as const).map((kind) => ({
      type: 'Feature',
      properties: { kind },
      geometry: {
        type: 'MultiLineString',
        coordinates: lines[kind].map((line) => line.map(onMap)),
      },
    })),
  }
}

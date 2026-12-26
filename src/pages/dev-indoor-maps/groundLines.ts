/**
 * The fine lines of the ground in "Real materials": the joints across the concrete sidewalks and a few cracks in the
 * asphalt. A picture that repeats cannot turn with each walk or stay clear of its own repeat, so these are drawn as
 * lines. The joints follow the shape of each walk. The cracks are made up, the same each time. No DOM.
 */
import { dice } from './groundTextures'

export type XY = [number, number]
export type GroundShapes = GeoJSON.FeatureCollection<GeoJSON.Polygon | GeoJSON.MultiPolygon, { kind: string }>
export type GroundLines = GeoJSON.FeatureCollection<GeoJSON.MultiLineString, { kind: 'joint' | 'crack' }>

/** Metres from one joint to the next, as measured by eye in street photos. */
const JOINT = 1.5
/** A walk wider than this has no rows of panels across it, and one wider than `TWO_ROWS` a joint along its middle too. */
const WIDEST = 6.5
const TWO_ROWS = 3.4
/** Brick, boards and steps have no joints of concrete. */
const NOT_CONCRETE = /^display-garden|bridge|steps/
/** Square metres of asphalt to one crack. */
const TO_A_CRACK = 260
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
  let odd = false
  for (const ring of rings)
    for (let i = 1; i < ring.length; i++) {
      const [ax, ay] = ring[i - 1]
      const [bx, by] = ring[i]
      if (ay > y !== by > y && x < ax + ((y - ay) * (bx - ax)) / (by - ay)) odd = !odd
    }
  return odd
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

/** Lines that wander a few metres and stop at the kerb. */
function cracks(rings: XY[][], roll: () => number): XY[][] {
  const [xs, ys] = [0, 1].map((k) => rings[0].map((p) => p[k]))
  const [west, south] = [Math.min(...xs), Math.min(...ys)]
  const [wide, high] = [Math.max(...xs) - west, Math.max(...ys) - south]
  const out: XY[][] = []
  for (let left = (wide * high) / TO_A_CRACK; left > roll(); left--) {
    let [x, y] = [west + roll() * wide, south + roll() * high]
    if (!holds(rings, x, y)) continue
    let heading = 2 * Math.PI * roll()
    const line: XY[] = [[x, y]]
    for (let steps = 5 + 14 * roll(); steps > 0; steps--) {
      const turned = heading + (roll() - 0.5) * 1.1
      heading += (roll() - 0.5) * 0.25
      x += 0.7 * Math.cos(turned)
      y += 0.7 * Math.sin(turned)
      if (!holds(rings, x, y)) break
      line.push([x, y])
    }
    if (line.length > 3) out.push(line)
  }
  return out
}

export function groundLines(shapes: GroundShapes): GroundLines {
  const lines: Record<'joint' | 'crack', XY[][]> = { joint: [], crack: [] }
  const roll = dice(23)
  for (const { id, properties, geometry } of shapes.features) {
    const { kind } = properties
    const paved = kind === 'walk' && !NOT_CONCRETE.test(String(id))
    if (!paved && kind !== 'road' && kind !== 'parking') continue
    for (const part of geometry.type === 'Polygon' ? [geometry.coordinates] : geometry.coordinates) {
      const rings = part.map((ring) => ring.map(onGround))
      if (paved) lines.joint.push(...joints(rings))
      else lines.crack.push(...cracks(rings, roll))
    }
  }
  return {
    type: 'FeatureCollection',
    features: (['joint', 'crack'] as const).map((kind) => ({
      type: 'Feature',
      properties: { kind },
      geometry: {
        type: 'MultiLineString',
        coordinates: lines[kind].map((line) => line.map(onMap)),
      },
    })),
  }
}

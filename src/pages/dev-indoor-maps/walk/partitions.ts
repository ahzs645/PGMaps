/**
 * The drawings of the Northern Sport Centre and the Forestry Laboratory leave out some walls between a room and a corridor.
 * What shows them is a gap as wide as a wall between two floors, with the room's doors in it. No DOM, no map.
 */
import type { DrawingFloor } from '../interiorDrawing'
import { containsPoint } from '../roomAreas'
import { outline, type Spot } from './indoorFaces'
import { CUT, threes, topsOf, wallsOf } from './planShapes'

/** Such a gap is this wide. */
const WIDE = [0.08, 0.5]
/** A gap is looked at in pieces of this length. A shorter run of them is no wall. */
const STEP = 0.1
const SHORT = 0.25
/** A partition ends this far from the middle line of a door, which is drawn from jamb to jamb. */
const CLEAR = 0.35

const open = new Set<string>(['track', 'gym', 'fitness'])

type Place = readonly [x: number, z: number]
const nearest = ([x, z]: Place, [a, , b, c, , d]: readonly number[]) => {
  const [dx, dz] = [c - a, d - b]
  const t = Math.max(0, Math.min(1, ((x - a) * dx + (z - b) * dz) / (dx * dx + dz * dz || 1)))
  return Math.hypot(a + dx * t - x, b + dz * t - z)
}

function boxes({ regions, walls, doors, cells }: DrawingFloor): Place[][] {
  const plates = regions.flatMap(({ positions }) => threes(positions, 0))
  const { inWall } = wallsOf(topsOf(walls))
  const { inWall: onFloor } = wallsOf(plates)
  const pairs = (ring: readonly number[]) =>
    Array.from({ length: ring.length / 2 }, (_, i) => [ring[2 * i] / 1000, ring[2 * i + 1] / 1000])
  // The running track and the decks in its corners are one open floor, with gaps between the pieces of the curves.
  const deck = (cells ?? []).filter(({ use }) => open.has(use)).map(({ rings }) => rings.map(pairs))
  const lines = Array.from({ length: doors.length / 18 }, (_, i) => doors.slice(18 * i, 18 * i + 6))
  const found: Place[][] = []
  const known: Spot[][] = []
  for (const [a, b] of outline(plates)) {
    const run = Math.hypot(b[0] - a[0], b[2] - a[2])
    if (run < STEP) continue
    const [dx, dz] = [(b[0] - a[0]) / run, (b[2] - a[2]) / run]
    const at = (t: number, by: number): Place => [a[0] + dx * t - dz * by, a[2] + dz * t + dx * by]
    const way = [1, -1].find((by) => !onFloor(...at(run / 2, 0.03 * by)))
    if (!way) continue
    const done = wallsOf(known).inWall
    /** How far it is to the floor across the gap, or 0 where this is no partition. */
    const across = (t: number) => {
      if (done(...at(t, way * 0.03)) || lines.some((line) => nearest(at(t, way * 0.1), line) < CLEAR)) return 0
      for (let far = 0.03; far < WIDE[1]; far += 0.02) {
        if (inWall(...at(t, way * far))) return 0
        if (onFloor(...at(t, way * far))) return far < WIDE[0] ? 0 : far
      }
      return 0
    }
    const count = Math.floor(run / STEP)
    const size = run / count
    for (let k = 0; k < count; k++) {
      const wide = across((k + 0.5) * size)
      if (!wide) continue
      const from = k
      while (k + 1 < count && Math.abs(across((k + 1.5) * size) - wide) < 0.05) k++
      const [start, end] = [from * size, (k + 1) * size]
      if (end - start < SHORT) continue
      const sides = [-0.3, wide + 0.3].map((by) => at((start + end) / 2, way * by))
      if (sides.every((side) => deck.some((rings) => containsPoint(rings, ...side)))) continue
      const box = [at(start, 0), at(end, 0), at(end, way * wide), at(start, way * wide)]
      found.push(box)
      const [p, q, r, s] = box.map(([x, z]): Spot => [x, 0, z])
      known.push([p, q, r], [p, r, s])
    }
  }
  return found
}

/** Upright and level triangles, as the drawings have their walls. */
function wallOf(box: readonly Place[]) {
  const top = CUT + 0.1
  const [a, b, c, d] = box.map(([x, z]) => [x, top, z])
  return [
    ...[a, b, c, a, c, d].flat(),
    ...box.flatMap(([x, z], i) => {
      const [u, w] = box[(i + 1) % box.length]
      return [x, 0, z, u, 0, w, u, top, w, x, 0, z, u, top, w, x, top, z]
    }),
  ]
}

const whole = new WeakMap<DrawingFloor, DrawingFloor>()
/** The drawing with its missing partitions. */
export function withPartitions(drawing: DrawingFloor): DrawingFloor {
  const known = whole.get(drawing)
  if (known) return known
  const made = { ...drawing, walls: [...drawing.walls, ...boxes(drawing).flatMap(wallOf)] }
  whole.set(drawing, made)
  return made
}

/** The ways in from someone inside: an outside door whose drawing has a wall right behind it gets its opening. */
import { lookOf, opening } from '../doorShapes'
import { doorSill, type WallDoor } from '../exteriorDoors'
import type { Storey } from '../mapFloors'
import type { Point } from '../shellSurfaces'
import type { Collector, Spot } from './indoorFaces'
import { without } from './indoorShell'
import { zeroOf } from './storeys'

/** How far behind the outside a wall of the drawing can be and still be the wall that the door goes through. */
const REACH = 0.6
/** How far from the outside its own side of the opening ends. */
const OWN = 0.16

/** `faces` with the walls behind a floor's outside doors cut open. `line` draws the sides of the openings that it cut. */
export function doorways(faces: Collector, doors: readonly WallDoor[], floor: Storey) {
  const ways = doors
    .filter((door) => door.storey === floor)
    .map((door) => {
      const { at, out } = door
      const { from, to, top } = opening(lookOf(door))
      const low = doorSill(door) - zeroOf(floor)
      const depth = ([x, , z]: Spot) => (x - at[0]) * out[0] + (z - at[1]) * out[1]
      /** Along the wall as `doorShapes.ts` has it. */
      const along = ([x, , z]: Spot) => (x - at[0]) * out[1] - (z - at[1]) * out[0]
      const planes = [
        (p: Spot) => 0.02 - depth(p),
        (p: Spot) => along(p) - from,
        (p: Spot) => to - along(p),
        (p: Spot) => low + top - p[1],
        (p: Spot) => p[1] - low + 0.02,
        (p: Spot) => depth(p) + REACH,
      ]
      /** The outside's own wall can be a little further out, right behind the door on it. */
      const front = lookOf(door).out ?? 0
      const shell = [(p: Spot) => front + 0.015 - depth(p), ...planes.slice(1)]
      const behind = [(p: Spot) => -OWN - 0.005 - depth(p), ...planes.slice(1)]
      const spot = (t: number, back: number, up: number): Spot => [
        at[0] + out[1] * t - out[0] * back,
        low + up,
        at[1] - out[0] * t - out[1] * back,
      ]
      const wider = (corners: readonly Spot[]) =>
        corners.some((p) => along(p) < from - 0.05 || along(p) > to + 0.05 || p[1] > low + top + 0.05)
      return { wider, planes, shell, behind, depth, along, spot, from, to, top, deepest: 0 }
    })
  /** How deep a wall across the opening is there, or 0 for one that only meets it, such as the hallway's own side. */
  const reach = (way: (typeof ways)[number], corners: readonly Spot[]) => {
    const [a, b] = [
      corners.reduce((p, q) => (way.along(q) < way.along(p) ? q : p)),
      corners.reduce((p, q) => (way.along(q) > way.along(p) ? q : p)),
    ]
    const slope = (way.depth(b) - way.depth(a)) / (way.along(b) - way.along(a))
    if (!(Math.abs(slope) < 0.5)) return 0
    const ends = [Math.max(way.from, way.along(a)), Math.min(way.to, way.along(b))]
    return ends[1] - ends[0] < 0.1 ? 0 : Math.max(...ends.map((t) => -way.depth(a) - slope * (t - way.along(a))))
  }
  const put: Collector['put'] = (part, corners, material, up, place, one) => {
    const inner = part === 'walls'
    if ((!inner && part !== 'outside') || place) return faces.put(part, corners, material, up, place, one)
    let rest = [corners.map(([x, y, z]): Point => [x, y, z])]
    for (const way of ways) {
      // The door itself is of the outside too, but no part of it is wider than its opening or behind its leaves.
      const planes = inner ? way.planes : way.wider(corners) ? way.shell : way.behind
      // Most walls are nowhere near.
      if (planes.some((plane) => corners.every((p) => plane(p) < 1e-3))) continue
      rest = rest.flatMap((shape) => without(shape, planes))
      way.deepest = Math.max(way.deepest, Math.min(REACH, reach(way, corners)))
    }
    for (const shape of rest) faces.put(part, shape, material, up)
  }
  const line = () => {
    for (const { spot, from, to, top, deepest } of ways) {
      if (deepest <= OWN) continue
      const side = (t: number) => [spot(t, OWN, 0), spot(t, deepest, 0), spot(t, deepest, top), spot(t, OWN, top)]
      faces.put('walls', side(from), 'plaster')
      faces.put('walls', side(to), 'plaster')
      faces.put(
        'walls',
        [spot(from, OWN, top), spot(from, deepest, top), spot(to, deepest, top), spot(to, OWN, top)],
        'plaster',
        false,
      )
    }
  }
  return { faces: { ...faces, put }, line }
}

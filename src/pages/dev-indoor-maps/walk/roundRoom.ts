/**
 * The smooth concrete over room 07-239 and the hall and ramps beside it, under the round outdoor stairs. North of the
 * walls beside the ramps it goes down with the steps, south of them up. Measured in photographs taken there
 * (docs/indoor-maps.md). No DOM, no map.
 */
import type { Point } from '../shellSurfaces'
import type { Spot } from './indoorFaces'
import { leftOf } from './indoorRoofs'
import { without, type Face } from './indoorShell'

/** The one centre of the stairs and the room, and the way of the walls beside its ramps, as in `round_room.py`. */
const [X, Z, TURN] = [25.978, 83.46, (15.91 * Math.PI) / 180]
/** How far out from the centre the concrete is how high over Floor 1, from its level middle on. */
type Line = readonly (readonly [reach: number, height: number])[]
const LEVEL = 2.1
/** Over the room, into its outer wall. */
const DOWN: Line = [
  [2.05, LEVEL],
  [3.9, 1.325],
]
/** Over the ramps and the hall, to the hall's own ceiling. The piece to 6.45 m is good to about 0.1 m. */
const UP: Line = [
  [2.31, LEVEL],
  [5.72, 3.73],
  [6.45, 4],
  [6.45, 4.115],
  [7.9, 4.115],
]
const SIDES = 64
/** How far out the stairs go, and what else the closed buildings have over the hall there. */
const [STAIRS, OTHERS] = [8.2, 6.45]

/** How far a place is north of the middle of the walls beside the ramps. */
const north = ([x, , z]: Point) => (x - X) * Math.sin(TURN) - (z - Z) * Math.cos(TURN)

export function roundCeiling(): Spot[][] {
  return Array.from({ length: SIDES }, (_, i) => {
    /** From the west end of the walls, over the room first. */
    const spot = (k: number, [reach, height]: Line[number]): Spot => {
      const turn = (2 * Math.PI * k) / SIDES + TURN
      return [X - reach * Math.cos(turn), height, Z - reach * Math.sin(turn)]
    }
    const line = 2 * i < SIDES ? DOWN : UP
    return line.map((end, k) =>
      k
        ? [spot(i, line[k - 1]), spot(i, end), spot(i + 1, end), spot(i + 1, line[k - 1])]
        : [[X, LEVEL, Z] as const, spot(i, end), spot(i + 1, end)],
    )
  }).flat()
}

const reach = ([x, , z]: Point) => Math.hypot(x - X, z - Z)
/** How high the concrete over the hall is this far out. */
function over(out: number) {
  const next = UP.findIndex(([far]) => far > out)
  if (next < 1) return next ? UP[UP.length - 1][1] : LEVEL
  const [[near, low], [far, high]] = [UP[next - 1], UP[next]]
  return low + ((high - low) * (out - near)) / (far - near)
}
const isStep = ({ material, shape }: Face) => material === 'steps' && shape.every((p) => reach(p) < STAIRS)

/**
 * The closed buildings draw the lower steps as whole rings, also in the hall and on the ramps, and a wall over the
 * ramps ends a little under the concrete. What is under it on that side goes.
 */
export function clearOfRound(faces: readonly Face[]): Face[] {
  const under = [(p: Point) => over(reach(p)) + 0.03 - p[1], (p: Point) => -north(p)]
  const near = [...under, (p: Point) => OTHERS - reach(p)]
  return faces.flatMap((face) => {
    const { shape, low } = face
    if (low > LEVEL + 2 || !shape.every((p) => reach(p) < STAIRS + 1)) return [face]
    if (isStep(face)) return leftOf(face, without(shape, under))
    // The foot of the stone outside stands in the wall beside the ramps, and came out by its end.
    const foot = [(p: Point) => 0.1 - p[1], (p: Point) => TO - north(p), near[2]]
    return leftOf(
      face,
      without(shape, near).flatMap((left) => without(left, foot)),
    )
  })
}

/** How far east or west of the centre a place is, along the walls beside the ramps. */
const along = ([x, , z]: Point) => (x - X) * Math.cos(TURN) + (z - Z) * Math.sin(TURN)
/** The second drawing of those walls: how far along it goes in the room, and from where to where it is north of the first. */
const [TWICE, FROM, TO] = [3.8, 0.19, 0.42]
/** Just under the carpet, or the side of the ledge shows as a thread on it. */
const CARPET = -0.29

/**
 * The drawing has the walls between the ramps and the room twice, side by side. Photographs show one, 0.42 m thick. The
 * hall `b7-room-239` leaves out the second one's sides (`ownWalls`), and here goes the ledge that is left at its foot.
 */
export function clearOfLedge(shape: readonly Spot[]): Point[][] {
  const whole = shape.map(([x, y, z]): Point => [x, y, z])
  if (!whole.some((p) => reach(p) < STAIRS)) return [whole]
  const beside = (side: number) => [
    (p: Point) => side * along(p),
    (p: Point) => TWICE - side * along(p),
    (p: Point) => north(p) - FROM,
    (p: Point) => TO - north(p),
    (p: Point) => p[1] - CARPET,
  ]
  return without(whole, beside(1)).flatMap((rest) => without(rest, beside(-1)))
}

/** The rest of the closed buildings, as the steps' undersides are not how the concrete under them looks. */
export const notRound = (faces: readonly Face[]) => faces.filter((face) => !isStep(face))

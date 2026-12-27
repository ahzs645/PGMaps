/**
 * The smooth concrete over room 07-239, under the round outdoor stairs: level below their landing, then down with the
 * steps to the outer wall. Measured in photographs taken in the room (docs/indoor-maps.md). No DOM, no map.
 */
import type { Collector, Spot } from './indoorFaces'

/** The one centre of the stairs and the room, and the way of the walls beside its ramps, as in `round_room.py`. */
const [X, Z, TURN] = [25.978, 83.46, (15.91 * Math.PI) / 180]
/** How high it is over Floor 1, how far out it stays level, and its fall per metre from there. */
const [LEVEL, EVEN, FALL] = [2.1, 2.05, 0.419]
/** Into the curved wall by the stage, and into the outer wall. */
const [STAGE, OUTER] = [2.25, 3.9]
const SIDES = 48

export function addRoundCeiling(faces: Collector) {
  /** `turn` goes round from the west end of the outer wall, through its middle. */
  const spot = (turn: number, reach: number): Spot => [
    X - reach * Math.cos(turn + TURN),
    LEVEL - (Math.sin(turn) > -1e-6 ? FALL * Math.max(0, reach - EVEN) : 0),
    Z - reach * Math.sin(turn + TURN),
  ]
  for (let i = 0; i < SIDES; i++) {
    const [a, b] = [i, i + 1].map((k) => (2 * Math.PI * k) / SIDES)
    const outside = 2 * i < SIDES
    faces.put(
      'ceiling',
      [[X, LEVEL, Z], spot(a, outside ? EVEN : STAGE), spot(b, outside ? EVEN : STAGE)],
      'plaster',
      false,
    )
    if (outside) faces.put('ceiling', [spot(a, EVEN), spot(a, OUTER), spot(b, OUTER), spot(b, EVEN)], 'plaster', false)
  }
}

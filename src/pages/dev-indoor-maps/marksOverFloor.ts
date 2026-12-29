/**
 * Which outdoor places stand over an open floor: on the deck or the terrace that is its roof. With the floor open those are
 * not drawn, and a symbol would float over the rooms. No DOM and no map.
 */
import { fitCampus, original } from './alignment'
import { onFloor, type CampusMark } from './campusMarks'
import { edgePoints } from './floorSurround'
import { venueFrame, type DisplayStorey } from './mapFloors'
import { mercator } from './mercator'

/** Metres in from the outline where a place is on the roof. Closer, it is on the wall or beside it. */
const IN = 1

const frame = venueFrame('main', fitCampus(original))
const [ox, oy] = frame.put(0, 0, 0)
const [ax, ay, bx, by] = [
  frame.put(1, 0, 0)[0] - ox,
  frame.put(1, 0, 0)[1] - oy,
  frame.put(0, 1, 0)[0] - ox,
  frame.put(0, 1, 0)[1] - oy,
]
/** A longitude and latitude in the main drawing's metres. */
function onPlan(at: readonly number[]) {
  const [e, s] = mercator([at[0], at[1]])
  const [u, v] = [e - frame.origin[0] - ox, s - frame.origin[1] - oy]
  const size = ax * by - ay * bx
  return [(u * by - v * bx) / size, (v * ax - u * ay) / size]
}

/** How far a place is inside the floor's outline, by the closest wall. Less than 0 is outside. */
function inside(edges: ReturnType<typeof edgePoints>, [x, z]: readonly number[]) {
  let [best, sign] = [Infinity, -1]
  for (const [a, b] of edges) {
    const [ux, uz] = [b.x - a.x, b.z - a.z]
    const t = Math.min(1, Math.max(0, ((x - a.x) * ux + (z - a.z) * uz) / (ux * ux + uz * uz)))
    const [dx, dz] = [x - a.x - t * ux, z - a.z - t * uz]
    const far = Math.hypot(dx, dz)
    // At a corner both walls are as close. The one that faces the place more tells its side.
    const facing = dx * a.out[0] + dz * a.out[1]
    if (far < best - 1e-6 || (far < best + 1e-6 && Math.abs(facing) > Math.abs(sign))) [best, sign] = [far, facing]
  }
  return sign < 0 ? best : -best
}

/**
 * The marks without the outdoor ones over the open floor of the joined buildings. The chosen one stays. Only Floor 1 has
 * decks and terraces for a roof, and the basement is under it.
 */
export function withoutOver(marks: readonly CampusMark[], storey: DisplayStorey, chosen?: string) {
  if (storey !== '1' && storey !== 'B') return marks
  const edges = edgePoints('1')
  return marks.filter((mark) => mark.id === chosen || onFloor(mark) || inside(edges, onPlan(mark.at)) < IN)
}

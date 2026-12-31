/**
 * The doors between the rooms that photographs show, for the first-person view (`door-leaves.json`). The floors draw
 * every doorway as an open one, and so do the rest stay: no photograph says what they have. Each is laid flat out of
 * the photographs it names, where it lies on the drawing's own doorway to about 0.2 m. No DOM, no map.
 */
import type { Opening } from '../doorOpenings'
import seen from '../door-leaves.json'
import { beam } from '../hallFrames'
import type { Storey } from '../mapFloors'
import type { Collector, Spot } from './indoorFaces'

/** The head of a door. */
export const HEAD = 2.1
/** From metres ahead of a place, to its side and up. `out` is the way ahead. */
export function standing(place: readonly number[], out: readonly number[], floor: number) {
  const size = Math.hypot(out[0], out[1])
  const [x, z] = [out[0] / size, out[1] / size]
  return ([ahead, side, up]: readonly number[]): Spot => [
    place[0] + ahead * x - side * z,
    floor + up,
    place[1] + ahead * z + side * x,
  ]
}
/** Puts blocks there, from and to ahead, to the side and up. One walks through what is in the part `doors`. */
export const boxes =
  (faces: Collector, at: ReturnType<typeof standing>) =>
  (part: string, material: string, [a0, a1]: number[], [s0, s1]: number[], [h0, h1]: number[]) => {
    const [ahead, side] = [(a0 + a1) / 2, (s0 + s1) / 2]
    for (const { corners } of beam([ahead, side, h0], [ahead, side, h1], [s1 - s0, a1 - a0]))
      faces.put(part, corners.map(at), material)
  }

/** What a leaf and its frame are of. `pane` leaves the middle of the leaf open, for its glass. */
const looks: Record<string, { leaf: string; frame: string; pane?: boolean; plate?: boolean }> = {
  birch: { leaf: 'timber-rail', frame: 'timber-rail', plate: true },
  brown: { leaf: 'door-wood', frame: 'door-wood', plate: true },
  blue: { leaf: 'blue-door', frame: 'blue-door' },
  glazed: { leaf: 'timber-rail', frame: 'timber-rail', pane: true },
}
/** Wider than this there are two leaves. Where they meet is assumed to be the middle. */
const ONE = 1.4
const [FRAME, OUT, THICK, STILE] = [0.06, 0.11, 0.022, 0.14]

const middle = ([a, b]: Opening) => [(a[0] + b[0]) / 2, (a[1] + b[1]) / 2]
/** The look of the door in a doorway, where a photograph has it. */
export const leafIn = (floor: Storey, line: Opening) => {
  const [x, z] = middle(line)
  return seen.find((door) => door.floor === floor && Math.hypot(door.at[0] - x, door.at[1] - z) < 0.1)?.look
}

/** A shut door in a doorway of the drawing. */
export function addLeaf(faces: Collector, line: Opening, look: string, floor: number) {
  const { leaf, frame, pane, plate } = looks[look]
  const [[ax, az], [bx, bz]] = line
  const run = Math.hypot(bx - ax, bz - az)
  const box = boxes(faces, standing(middle(line), [bz - az, ax - bx], floor))
  const half = run / 2
  for (const [from, to] of run > ONE
    ? [
        [-half, -0.003],
        [0.003, half],
      ]
    : [[-half, half]]) {
    const [thick, up] = [
      [-THICK, THICK],
      [0.01, HEAD],
    ]
    if (pane) {
      box('doors', leaf, thick, [from, from + STILE], up)
      box('doors', leaf, thick, [to - STILE, to], up)
      box('doors', leaf, thick, [from + STILE, to - STILE], [0.01, 0.3])
      box('doors', leaf, thick, [from + STILE, to - STILE], [HEAD - STILE, HEAD])
    } else box('doors', leaf, thick, [from, to], up)
    if (plate) box('doors', 'white-steel', [-THICK - 0.002, THICK + 0.002], [from + 0.03, to - 0.03], [0.02, 0.24])
  }
  box('halls', frame, [-OUT, OUT], [-half - FRAME, 0.01 - half], [0, HEAD + FRAME])
  box('halls', frame, [-OUT, OUT], [half - 0.01, half + FRAME], [0, HEAD + FRAME])
  box('halls', frame, [-OUT, OUT], [-half, half], [HEAD - 0.01, HEAD + FRAME])
}

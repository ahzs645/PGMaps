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

/**
 * What a leaf and its frame are of. `pane` leaves the middle of the leaf open, for its glass, with a rail at `rail`.
 * The colours, the frame's width and its height are from six photographs of doors in Building 06.
 */
const looks: Record<string, { leaf: string; frame: string; pane?: boolean; rail?: number; plate?: boolean }> = {
  birch: { leaf: 'plywood-ceiling', frame: 'timber-rail', plate: true },
  brown: { leaf: 'red-brown-door', frame: 'red-brown-door', plate: true },
  blue: { leaf: 'blue-door', frame: 'blue-door' },
  red: { leaf: 'red-door', frame: 'pale-frame', plate: true },
  metal: { leaf: 'door-metal', frame: 'door-metal', pane: true },
  glazed: { leaf: 'timber-rail', frame: 'timber-rail', pane: true },
  fire: { leaf: 'plywood-ceiling', frame: 'timber-rail', pane: true, rail: 0.95, plate: true },
}
/** Wider than this there are two leaves. Where they meet is assumed to be the middle. */
const ONE = 1.4
const [FRAME, TOP, PROUD, THICK, STILE] = [0.1, 0.13, 0.015, 0.022, 0.14]
/** Where a wall stands off the middle of its doorway, for one that the drawing has no wall beside. */
const WALL = 0.09

const middle = ([a, b]: Opening) => [(a[0] + b[0]) / 2, (a[1] + b[1]) / 2]
/**
 * A door that photographs show. `open` is the way in which its leaves stand open, east and south, and `end` where the
 * nearer end of its doorway is, if the drawing has it wider.
 */
export interface Door {
  floor: string
  at: number[]
  look: string
  open?: number[]
  end?: number[]
}
const doors: readonly Door[] = seen
/** The door in a doorway, where a photograph has it. */
export const doorIn = (floor: Storey, line: Opening) => {
  const [x, z] = middle(line)
  return doors.find((door) => door.floor === floor && Math.hypot(door.at[0] - x, door.at[1] - z) < 0.1)
}

/** Both ends of a door's doorway. */
export function doorway({ end }: Door, [a, b]: Opening): Opening {
  if (!end) return [a, b]
  const [x, z] = end
  const first = Math.hypot(a[0] - x, a[1] - z) < Math.hypot(b[0] - x, b[1] - z)
  return first ? [[x, z], b] : [a, [x, z]]
}

/** A door in a doorway of the drawing. `walls` is how far off its middle the wall stands to the left of the line and right. */
export function addLeaf(
  faces: Collector,
  line: Opening,
  { look, open }: Pick<Door, 'look' | 'open'>,
  floor: number,
  walls: readonly [number, number] = [WALL, WALL],
) {
  const { leaf, frame, pane, rail, plate } = looks[look]
  const [[ax, az], [bx, bz]] = line
  const run = Math.hypot(bx - ax, bz - az)
  const out = [bz - az, ax - bx]
  const box = boxes(faces, standing(middle(line), out, floor))
  const half = run / 2
  const leaves =
    run > ONE
      ? [
          [-half, -0.003],
          [0.003, half],
        ]
      : [[-half, half]]
  for (const [from, to] of leaves) {
    // An open leaf is the shut one turned a quarter round its hinge, which is on the jamb.
    const width = to - from
    const hinge = from < 0 ? from : to
    const ahead = open && Math.sign(open[0] * out[0] + open[1] * out[1])
    const put = (material: string, thick: number, [s0, s1]: number[], up: number[]) => {
      if (!ahead) return box('doors', material, [-thick, thick], [from + s0, from + s1], up)
      const inner = hinge + (from < 0 ? THICK : -THICK)
      const [d0, d1] = from < 0 ? [s0, s1] : [width - s1, width - s0]
      box(
        'doors',
        material,
        [ahead * d0, ahead * d1].sort((a, b) => a - b),
        [inner - thick, inner + thick],
        up,
      )
    }
    if (pane) {
      put(leaf, THICK, [0, STILE], [0.01, HEAD])
      put(leaf, THICK, [width - STILE, width], [0.01, HEAD])
      put(leaf, THICK, [STILE, width - STILE], [0.01, 0.3])
      put(leaf, THICK, [STILE, width - STILE], [HEAD - STILE, HEAD])
      if (rail) put(leaf, THICK, [STILE, width - STILE], [rail - STILE / 2, rail + STILE / 2])
    } else put(leaf, THICK, [0, width], [0.01, HEAD])
    if (plate) put('kick-steel', THICK + 0.002, [0.03, width - 0.03], [0.02, 0.27])
  }
  // It stands out of the wall on both sides, by which the wall's own edge at the doorway is covered.
  const deep = [-walls[0] - PROUD, walls[1] + PROUD]
  box('halls', frame, deep, [-half - FRAME, 0.01 - half], [0, HEAD + TOP])
  box('halls', frame, deep, [half - 0.01, half + FRAME], [0, HEAD + TOP])
  box('halls', frame, deep, [0.01 - half, half - 0.01], [HEAD - 0.01, HEAD + TOP])
}

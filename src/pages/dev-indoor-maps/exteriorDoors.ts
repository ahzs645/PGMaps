/**
 * The ways in, as doors on the outside of the closed 3D buildings: which wall each entrance goes through,
 * and the door drawn there. The entrances are the ones that directions use. No DOM and no map.
 */
import type { Outline } from './campus'
import ground from './campus-ground.json'
import { entranceCandidates } from './entrances'
import { facilityPaths, type Facility } from './facilityRoutes'
import { storeyElevation, venueOf, type Frame, type Storey, type Venue } from './mapFloors'
import type { Walking, XY } from './walking'

export interface WallDoor {
  /** The entrance's room, or the way it faces where a room has two. */
  id: string
  venue: Venue
  storey: Storey
  /** The middle of the door on the wall, in the drawing's metres. */
  at: XY
  /** Unit vector out of the building. */
  out: XY
  /** The sill above the drawing's zero. */
  sill: number
  width: number
}

interface Way {
  id: string
  storey: Storey
  inside: XY
  /** Where the entrance's path crosses the sill. */
  sill: XY
  height: number
}

/** Entrances whose sill is at a stair behind the outside wall: a place inside the building's own door, and its middle. */
const outerDoors: Record<string, [inside: XY, door: XY]> = {
  '08-267': [
    [-17.84, -131.06],
    [-18.12, -132.02],
  ],
}

function waysIn(network: Walking): Way[] {
  return [
    ...entranceCandidates(network).flatMap(({ room, floor, x, z, via, sill, height }): Way[] => {
      if (!via || !sill) return []
      const line = [[x, z], ...via] as XY[]
      const [inside, door] = outerDoors[room] ?? [line[sill - 1], line[sill]]
      return [{ id: room, storey: floor as Storey, inside, sill: door, height }]
    }),
    ...facilityPaths()
      .filter((path) => path.kind === 'entrances')
      .map(
        ({ level, points }): Way => ({
          id: level,
          storey: level,
          inside: points[1],
          sill: points[0],
          height: storeyElevation(level) - storeyElevation(`${venueOf(level) as Facility}-1`),
        }),
      ),
  ]
}

/** An upright face: its line on the plan and its height. */
interface Face {
  a: XY
  b: XY
  length: number
  low: number
  high: number
}
interface Faces {
  walls: Face[]
  /** The openings down to the floor that the building's model has: doors, and some windows. */
  openings: Face[]
}
/** `prepare-exterior.py` paints these: an opening's frame, then glass, what is on a door, stairs and rails. */
const FRAME = 0x305465
const others = [0x4e8794, 0x83b4bf, 0x9ccbd2, 0x526c79, 0xdeeae8, 0x617e91, 0x274654, 0x406576]
/** The walls of rooms, behind the outside ones. */
const INNER = 0x8c9faa
const notWalls = new Set([...others, INNER])

const read = new WeakMap<Outline, Faces>()
function facesOf(shell: Outline & { hidden?: number }): Faces {
  const known = read.get(shell)
  if (known) return known
  const faces: Faces = { walls: [], openings: [] }
  const { positions: p, colors, indices, hidden = 0 } = shell
  for (let i = hidden; i < indices.length; i += 3) {
    const [u, v, w] = [3 * indices[i], 3 * indices[i + 1], 3 * indices[i + 2]]
    const colour = (colors[u] << 16) | (colors[u + 1] << 8) | colors[u + 2]
    if (notWalls.has(colour)) continue
    const same = (a: number, b: number) => p[a] === p[b] && p[a + 2] === p[b + 2]
    const ends = same(u, v) ? [u, w] : same(v, w) ? [v, u] : same(w, u) ? [w, v] : undefined
    if (!ends) continue
    const [a, b] = ends.map((k): XY => [p[k], p[k + 2]])
    const length = Math.hypot(b[0] - a[0], b[1] - a[1])
    if (length < 0.3) continue
    const heights = [p[u + 1], p[v + 1], p[w + 1]]
    const low = Math.min(...heights)
    const face = { a, b, length, low, high: Math.max(...heights) }
    if (colour === FRAME) {
      if (length > 0.8 && face.high - low > 1.9) faces.openings.push(face)
    }
    // The base of a wall is drawn down into the ground (`shellVertices`).
    else faces.walls.push(low === 0 ? { ...face, low: -Infinity } : face)
  }
  read.set(shell, faces)
  return faces
}

/** Where a point is along a face that looks this way, in metres, and how far in front of it. `turn` is how much
 * the face looks another way: 0 not at all, 1 at a right angle. */
const against = ({ a, b, length }: Face, [x, z]: XY, [nx, nz]: XY) => ({
  along: ((x - a[0]) * (b[0] - a[0]) + (z - a[1]) * (b[1] - a[1])) / length,
  front: (x - a[0]) * nx + (z - a[1]) * nz,
  turn: Math.abs((b[0] - a[0]) * nx + (b[1] - a[1]) * nz) / length,
})
/** Faces less than this apart are layers of one wall. */
const LAYERS = 0.6

/** The door's own height, with the frame over it. */
const HEAD = 2.4
const FRAME_WIDTH = 0.35
const TALL = HEAD + FRAME_WIDTH
const NARROW = 1.5
const WIDE = 2.4
/** How far out of the outside wall an entrance's sill may be, and how far in: behind a porch or a stair. */
const BEFORE = 0.6
const BEHIND = 7
const ASIDE = 1.6

/** The door of each entrance on the outside of its building, and the entrances with no wall to put one in. */
export function wallDoors(network: Walking, shells: Record<Venue, Outline>) {
  const doors: WallDoor[] = []
  const missing: string[] = []
  for (const { id, storey, inside, sill, height } of waysIn(network)) {
    const venue = venueOf(storey)
    const { walls, openings } = facesOf(shells[venue])
    const reach = Math.hypot(sill[0] - inside[0], sill[1] - inside[1])
    const way: XY = [(sill[0] - inside[0]) / reach, (sill[1] - inside[1]) / reach]
    const beside = walls.filter(({ low, high }) => low < height + 0.4 && high > height + 1.2)
    let best: { wall: Face; out: XY; at: XY; off: number } | undefined
    for (const wall of beside) {
      const normal: XY = [(wall.b[1] - wall.a[1]) / wall.length, (wall.a[0] - wall.b[0]) / wall.length]
      const facing = normal[0] * way[0] + normal[1] * way[1]
      if (Math.abs(facing) < 0.7 || wall.length < 1) continue
      const out: XY = facing > 0 ? normal : [-normal[0], -normal[1]]
      const { along, front } = against(wall, sill, out)
      // A door in a longer wall keeps clear of its corners.
      const edge = Math.min(wall.length / 2, NARROW / 2)
      const t = Math.min(wall.length - edge, Math.max(edge, along)) / wall.length
      const at: XY = [wall.a[0] + (wall.b[0] - wall.a[0]) * t, wall.a[1] + (wall.b[1] - wall.a[1]) * t]
      const off = Math.hypot(at[0] - sill[0], at[1] - sill[1])
      if (front > BEFORE || front < -BEHIND || Math.abs(along - t * wall.length) > ASIDE) continue
      if (!best || off < best.off) best = { wall, out, at, off }
    }
    if (!best) {
      missing.push(id)
      continue
    }
    const { out } = best
    // Several faces can stand one before the other there. The door goes on the outermost.
    const ahead = beside.map((wall) => {
      const { along, front, turn } = against(wall, best.at, out)
      return turn < 0.02 && along > -0.01 && along < wall.length + 0.01 && front > -LAYERS ? -front : 0
    })
    const proud = Math.max(0, ...ahead)
    let at: XY = [best.at[0] + out[0] * proud, best.at[1] + out[1] * proud]
    // The model's own door is the better place and width.
    const near = openings
      .filter(({ low }) => Math.abs(low - height) < 0.4)
      .map((face) => ({ face, ...against(face, at, out) }))
      .filter(
        ({ face, along, front, turn }) =>
          turn < 0.05 && Math.abs(front) < LAYERS && Math.abs(along - face.length / 2) < ASIDE,
      )
      .sort((p, q) => Math.abs(p.along - p.face.length / 2) - Math.abs(q.along - q.face.length / 2))[0]
    if (near) {
      const { a, b } = near.face
      const clear = Math.max(0, near.front)
      at = [(a[0] + b[0]) / 2 + out[0] * clear, (a[1] + b[1]) / 2 + out[1] * clear]
    }
    const room = near?.face.length ?? Math.min(best.wall.length, 1.9)
    doors.push({ id, venue, storey, at, out, sill: height, width: Math.min(WIDE, Math.max(NARROW, room)) })
  }
  return { doors, missing }
}

/** Metres above the datum of a door's sill, on a building whose Floor 1 is at `base`. */
export const doorSill = ({ venue, sill }: WallDoor, base = ground.floor1) =>
  (venue === 'main' ? base : storeyElevation(`${venue}-1`)) + sill

/** A step goes down to the ground where that is this near under the sill. */
const STEP = 3
const THICK = 0.15
/** The foot of a door's step. The map's ground is smoother than the real one, so it can be over a sill too. */
export const stepFoot = (sill: number, terrain?: number | null) =>
  terrain && terrain < sill && terrain > sill - STEP ? terrain - 0.3 : sill - THICK

type RGB = readonly [number, number, number]
const rgb = (hex: string) => [1, 3, 5].map((i) => parseInt(hex.slice(i, i + 2), 16) / 255) as unknown as RGB
/** The blue of the floors' openings between pale frames. At night the glass is lit. */
const doorColours = (dark: boolean) =>
  Object.fromEntries(
    Object.entries(
      dark
        ? { frame: '#dfeaf0', edge: '#a9bac4', glass: '#5db4f5', line: '#17405f', roof: '#c4d5de', step: '#8fa3ae' }
        : { frame: '#ffffff', edge: '#c9d6dc', glass: '#3f97e0', line: '#ffffff', roof: '#1d5f97', step: '#eef2f3' },
    ).map(([part, hex]) => [part, rgb(hex)]),
  ) as Record<'frame' | 'edge' | 'glass' | 'line' | 'roof' | 'step', RGB>

/** Where a corner of a door goes: metres along the wall, out of it and above the sill. */
type Corner = [along: number, out: number, up: number]

/** Triangles for `sceneLayer`: glass in a frame with a small roof over it, and on their own the steps, which the
 * ground may cover. `terrain` gives the ground's height at a longitude and latitude. */
export function doorVertices(
  frame: Frame,
  doors: readonly WallDoor[],
  dark: boolean,
  base?: number,
  terrain?: (at: XY) => number | null,
) {
  const colours = doorColours(dark)
  const panels: number[] = []
  const steps: number[] = []
  let values = panels
  for (const door of doors) {
    const { at, out, width } = door
    const sill = doorSill(door, base)
    const foot = stepFoot(sill, terrain?.(frame.at(at[0] + out[0], at[1] + out[1])))
    const point = ([u, n, y]: Corner, colour: RGB) =>
      values.push(...frame.put(at[0] - out[1] * u + out[0] * n, at[1] + out[0] * u + out[1] * n, sill + y), ...colour)
    const face = (a: Corner, b: Corner, c: Corner, d: Corner, colour: RGB) =>
      [a, b, c, a, c, d].forEach((corner) => point(corner, colour))
    /** A block without the two faces nobody sees: its back and its underside. */
    const block = ([u, v]: number[], [n, m]: number[], [y, h]: number[], front: RGB, side: RGB, top: RGB) => {
      face([u, m, y], [v, m, y], [v, m, h], [u, m, h], front)
      face([u, n, y], [u, m, y], [u, m, h], [u, n, h], side)
      face([v, n, y], [v, m, y], [v, m, h], [v, n, h], side)
      face([u, n, h], [v, n, h], [v, m, h], [u, m, h], top)
    }
    const half = width / 2
    const full = half + FRAME_WIDTH
    const { frame: pale, edge, glass, line, roof, step } = colours
    for (const side of [-1, 1]) {
      const [u, v] = [side * half, side * full].sort((a, b) => a - b)
      block([u, v], [0, 0.25], [0, TALL], pale, edge, pale)
    }
    block([-half, half], [0, 0.25], [HEAD, TALL], pale, edge, pale)
    face([-half, 0.1, 0], [half, 0.1, 0], [half, 0.1, HEAD], [-half, 0.1, HEAD], glass)
    // The leaves of a double door meet in the middle.
    if (width > 1.5) face([-0.05, 0.12, 0], [0.05, 0.12, 0], [0.05, 0.12, HEAD], [-0.05, 0.12, HEAD], line)
    block([-full - 0.25, full + 0.25], [0, 0.7], [TALL, TALL + 0.2], roof, roof, roof)
    // Under the sill: a deck covers it, and it stays whole when a floor cuts the building at its sill.
    values = steps
    block([-full, full], [0, 1.1], [foot - sill, -0.02], edge, edge, step)
    values = panels
  }
  return { panels: new Float32Array(panels), steps: new Float32Array(steps) }
}

/**
 * The closed buildings for someone inside: the outside walls with their windows open on this storey, and the undersides
 * of the roofs. It takes the place of the closed exterior of `outdoors.ts` while a floor is on show. No DOM, no map.
 */
import type { ClosedFaces } from '../closedBuildings'
import { fallbackGround, venueOf, type Storey } from '../mapFloors'
import ground from '../campus-ground.json'
import { split, type Point } from '../shellSurfaces'
import type { Collector, Spot } from './indoorFaces'
import { outdoorsDrop, slabOf, type HeightGrid } from './storeys'

/** What one can look through. */
export const isGlass = (material: string) => /glass|pane$|window$|curtain|skylight/.test(material)
const isBar = (material: string) => /frame|rail|trim|silver-metal|glulam/.test(material)
/** A bar is slender. What is wider and higher than this is a sheet behind the panes, and has holes for them as a wall has. */
const SHEET = 1
export const isSheet = ({ from, to, low, high, sheet }: Face) => sheet || (to - from > SHEET && high - low > SHEET)
/** Rooms' own walls and slabs that show in the closed exterior. The floors have better ones. */
const isInside = (material: string) => material === 'plaster'

/** A pane lies this close to the wall that it is a window of. The stone by the courtyard stands 0.24 m before its glass. */
const PROUD = 0.3
/** The Forestry Laboratory's windows are pale plates this wide and high, a little over a floor. */
const PLATE = 1.2

export interface Face {
  shape: Point[]
  material: string
  /** An upright one's line on the plan: the way it runs, across it, and how far off the middle it is. */
  way?: [number, number]
  off: number
  from: number
  to: number
  low: number
  high: number
  /** How far under its real height it is. */
  drop: number
  /** The front or side of a step over a room, which shows from under it: no wall. */
  step?: boolean
  /** What is left of a sheet that a hall cut (`clears`), however small. */
  sheet?: boolean
}

export function shellFaces(closed: ClosedFaces, floor: Storey): Face[] {
  const venue = venueOf(floor)
  const { positions: p, indices, material } = closed
  const foot = venue === 'main' ? fallbackGround.foot - ground.floor1 : 0
  const faces: Face[] = []
  for (let i = 0; i < indices.length; i += 3) {
    const name = material?.(indices[i]) ?? ''
    // What has no material is a floor of theirs.
    if (isInside(name) || (venue !== 'main' && !name)) continue
    const v = [3 * indices[i], 3 * indices[i + 1], 3 * indices[i + 2]]
    const drop = outdoorsDrop(floor, (p[v[0]] + p[v[1]] + p[v[2]]) / 3, (p[v[0] + 2] + p[v[1] + 2] + p[v[2] + 2]) / 3)
    const shape = v.map((k): Point => [p[k], (p[k + 1] || foot) - drop, p[k + 2]])
    const [a, b, c] = shape
    const [ux, uy, uz] = [b[0] - a[0], b[1] - a[1], b[2] - a[2]]
    const [wx, wy, wz] = [c[0] - a[0], c[1] - a[1], c[2] - a[2]]
    const normal = [uy * wz - uz * wy, uz * wx - ux * wz, ux * wy - uy * wx]
    const size = Math.hypot(...normal)
    if (size < 1e-6) continue
    const heights = [a[1], b[1], c[1]]
    const face: Face = { shape, material: name, off: 0, from: 0, to: 0, low: Math.min(...heights), high: 0, drop }
    face.high = Math.max(...heights)
    if (Math.abs(normal[1]) < 0.02 * size) {
      const run = Math.hypot(normal[0], normal[2])
      let [tx, tz] = [-normal[2] / run, normal[0] / run]
      if (tx < 0 || (tx === 0 && tz < 0)) [tx, tz] = [-tx, -tz]
      const along = shape.map(([x, , z]) => x * tx + z * tz)
      face.way = [tx, tz]
      face.off = a[2] * tx - a[0] * tz
      face.from = Math.min(...along)
      face.to = Math.max(...along)
      if (
        venue === '11' &&
        name === 'pale-frame' &&
        face.low > 0.5 &&
        face.to - face.from > PLATE &&
        face.high - face.low > PLATE
      )
        face.material = 'blue-glass'
    }
    faces.push(face)
  }
  return faces
}

/**
 * Takes what stands on the ground beside the rooms out of the shell: decks, outdoor steps, roofs on posts. It has its real
 * height back, as it goes up and down with the outdoors.
 */
export function yardOf(faces: readonly Face[], rooms: HeightGrid): { shell: Face[]; yard: Face[] } {
  const wide = rooms.round(1)
  const inYard = ({ shape, way }: Face) => {
    const [x, z] = [0, 2].map((k) => shape.reduce((sum, p) => sum + p[k], 0) / shape.length)
    return way
      ? !wide.has(x, z)
      : shape.every((p) => [0, 0.4, 0.8].every((by) => !rooms.has(x + (p[0] - x) * by, z + (p[2] - z) * by)))
  }
  const [shell, yard]: [Face[], Face[]] = [[], []]
  for (const face of faces) (inYard(face) ? yard : shell).push(face)
  return {
    shell,
    yard: yard.map((face) => ({ ...face, shape: face.shape.map(([x, y, z]): Point => [x, y + face.drop, z]) })),
  }
}

/** What is left of a flat shape outside all of the planes' common inside. */
export function without(shape: Point[], planes: ((p: Point) => number)[]) {
  const rest: Point[][] = []
  let inside = shape
  for (const plane of planes) {
    const [near, far] = split(inside, plane)
    if (far.length > 2) rest.push(far)
    inside = near
    if (inside.length < 3) return [shape]
  }
  return rest
}

/** Bars between two panes are at most this wide, and the band between two rows this high. */
const [BETWEEN, BAND] = [0.25, 0.4]
/** Panes this close to one plane are of one window, metres. */
const PLANE = 0.06
export type Window = Pick<Face, 'off' | 'from' | 'to' | 'low' | 'high'> & {
  way: [number, number]
  /** It also cuts a wall that stands up to 10 degrees off it. */
  loose?: boolean
}
export const parallel = (a: readonly number[], b: readonly number[], least = 0.9995) =>
  Math.abs(a[0] * b[0] + a[1] * b[1]) > least
/** How far a window's glass is from a wall beside it. Not from their distances to the middle of the campus: a tenth of a degree is much there. */
export function apart({ way, off, from, to }: Window, wall: readonly (readonly [number, number, number])[]) {
  const middle = (from + to) / 2
  let [sum, all] = [0, 0]
  for (const [x, , z] of wall) {
    // The wall's own height off the plane at the window, from its corners on both sides of that.
    const weight = 1 / (0.1 + Math.abs(x * way[0] + z * way[1] - middle))
    sum += weight * (off - (z * way[0] - x * way[1]))
    all += weight
  }
  return sum / all
}

/** Metres to a side of the squares that windows are looked up by, and how far beside a wall they are looked for. */
const [SQUARE, REACH] = [4, 1]
/** Windows by where they are on the plan. */
export function byPlace<W extends Window>(windows: readonly W[]) {
  const squares = new Map<string, W[]>()
  const each = (xs: number[], zs: number[], by: number, visit: (key: string) => void) => {
    const [x0, x1, z0, z1] = [Math.min(...xs) - by, Math.max(...xs) + by, Math.min(...zs) - by, Math.max(...zs) + by]
    for (let i = Math.floor(x0 / SQUARE); i <= Math.floor(x1 / SQUARE); i++)
      for (let k = Math.floor(z0 / SQUARE); k <= Math.floor(z1 / SQUARE); k++) visit(i + ' ' + k)
  }
  for (const one of windows) {
    const { way, off, from, to } = one
    const [xs, zs] = [
      [from, to].map((at) => at * way[0] - off * way[1]),
      [from, to].map((at) => at * way[1] + off * way[0]),
    ]
    each(xs, zs, 0, (key) => {
      const list = squares.get(key)
      if (list) list.push(one)
      else squares.set(key, [one])
    })
  }
  return (wall: readonly (readonly [number, number, number])[]) => {
    const found = new Set<W>()
    const [xs, zs] = [wall.map(([x]) => x), wall.map(([, , z]) => z)]
    each(xs, zs, REACH, (key) => squares.get(key)?.forEach((one) => found.add(one)))
    return found
  }
}

/**
 * A pane as a wall measures along itself. Both count from the middle of the campus, where the twentieth of a degree that two
 * faces of one window differ by is over 10 cm.
 */
function seenAlong(pane: Window, [tx, tz]: readonly number[]): Window {
  const at = (s: number) => (s * pane.way[0] - pane.off * pane.way[1]) * tx + (s * pane.way[1] + pane.off * pane.way[0]) * tz // prettier-ignore
  const [a, b] = [at(pane.from), at(pane.to)]
  return { ...pane, from: Math.min(a, b), to: Math.max(a, b) }
}
/** Whether a board has a whole pane in it. They are measured one by one, and differ by a few centimetres. */
const holds = (board: Face, pane: Window, by = 0.05) =>
  pane.from > board.from - by && pane.to < board.to + by && pane.low > board.low - by && pane.high < board.high + by

/** Takes the windows that `low` to `high` touches out of the walls they are drawn on, or that are `proud` of them. */
export function openWalls(faces: readonly Face[], low: number, high: number, proud = PROUD) {
  const panes = faces.filter(
    (f) => f.way && isGlass(f.material) && f.high > low && f.low < high && f.high - f.low > 0.2 && f.to - f.from > 0.15,
  )
  const once = new Map<string, Face>()
  // Two triangles make a pane, and share its rectangle.
  for (const pane of panes)
    once.set([pane.way![0], pane.off, pane.from, pane.to, pane.low, pane.high].map((v) => v.toFixed(2)).join(), pane)
  const holes = byPlace([...once.values()].map((pane) => ({ ...pane, way: pane.way! })))
  return faces.map((wall) => {
    if (!wall.way || isGlass(wall.material) || wall.high < low || wall.low > high) return [wall.shape]
    // A small window has a board behind its pane too. That one holds all of the pane, which a bar never does.
    const bar = isBar(wall.material) && !isSheet(wall)
    if (bar && Math.min(wall.to - wall.from, wall.high - wall.low) < 0.2) return [wall.shape]
    const { way } = wall
    let rest = [wall.shape]
    for (const pane of holes(wall.shape)) {
      const hole = seenAlong(pane, way)
      if (bar && !holds(wall, hole)) continue
      if (
        hole.to < wall.from + 0.02 ||
        hole.from > wall.to - 0.02 ||
        hole.high < wall.low + 0.02 ||
        hole.low > wall.high - 0.02 ||
        !parallel(hole.way, way) ||
        Math.abs(apart(hole, wall.shape)) > proud
      )
        continue
      const along = ([x, , z]: Point) => x * way[0] + z * way[1]
      rest = rest.flatMap((shape) =>
        without(shape, [
          (p) => along(p) - hole.from,
          (p) => hole.to - along(p),
          (p) => p[1] - hole.low,
          (p) => hole.high - p[1],
        ]),
      )
    }
    return rest
  })
}

/**
 * The panes that `low` to `high` touches, each once, and what is between those that only bars part. A wall some way
 * inside the glass has one opening for them all.
 */
export function windowsOf(faces: readonly Face[], low: number, high: number): Window[] {
  const once = new Map<string, Window>()
  for (const { way, material, off, from, to, low: foot, high: head } of faces) {
    if (!way || !isGlass(material) || head < low || foot > high || head - foot < 0.2 || to - from < 0.15) continue
    const key = [way[0], off, from, to, foot, head].map((v) => v.toFixed(2)).join()
    once.set(key, { way, off, from, to, low: foot, high: head })
  }
  const panes = [...once.values()].sort((a, b) => a.off - b.off)
  /** What lies between each two of a window that `gap` finds something between. */
  const between = (list: readonly Window[], gap: (a: Window, b: Window) => Window | undefined) => {
    const found: Window[] = []
    for (let i = 0; i < list.length; i++)
      for (let k = i + 1; k < list.length && list[k].off - list[i].off < PLANE; k++)
        if (parallel(list[i].way, list[k].way)) {
          const one = gap(list[i], list[k]) ?? gap(list[k], list[i])
          if (one) found.push(one)
        }
    return found
  }
  const beside = between(panes, (a, b) => {
    const [foot, head] = [Math.max(a.low, b.low), Math.min(a.high, b.high)]
    if (b.from - a.to < 0.005 || b.from - a.to > BETWEEN || head - foot < 0.2) return
    return { ...a, from: a.to, to: b.from, low: foot, high: head }
  })
  const rows = [...panes, ...beside].sort((a, b) => a.off - b.off)
  const over = between(rows, (a, b) => {
    const [from, to] = [Math.max(a.from, b.from), Math.min(a.to, b.to)]
    if (b.low - a.high < 0.005 || b.low - a.high > BAND || to - from < 0.02) return
    return { ...a, from, to, low: a.high, high: b.low }
  })
  return [...rows, ...over]
}

/** The longest piece of a wall that is taken to have the same floor beside it. */
const PIECE = 1.5

/**
 * The shell for a floor: its glass, its walls, and a plain inner face where they look into the storey. A wall that the
 * drawing has floor on both sides of is one that a later building was put against, and stands in the middle of a room.
 */
export function addShell(
  faces: Collector,
  shell: readonly Face[],
  floor: Storey,
  floors: HeightGrid,
  topAt: (x: number, z: number) => number,
) {
  const slab = slabOf(floor)
  const low = slab - (floor === '1' ? 1 : 0) + 0.1
  const most = slab + 5
  const open = openWalls(shell, low, most)
  shell.forEach((face, i) => {
    const { material, way, high, low: under, step } = face
    const glass = isGlass(material)
    const part = glass ? 'outside-glass' : 'outside'
    // As large as a wall, it is one: between two rooms nobody sees it.
    const sheet = isBar(material) && isSheet(face)
    if (!way || glass || step || (isBar(material) && !sheet) || high < low || under > most) {
      for (const shape of open[i]) faces.put(part, shape, material || 'plaster')
      return
    }
    const along = ([x, , z]: Point) => x * way[0] + z * way[1]
    const paint = (shape: Point[]) => shape.length > 2 && faces.put(part, shape, material || 'plaster')
    for (const whole of open[i]) {
      const spans = whole.map(along)
      const [from, to] = [Math.min(...spans), Math.max(...spans)]
      const pieces = Math.max(1, Math.ceil((to - from) / PIECE))
      const end = (k: number) => from + ((to - from) * k) / pieces
      const off = whole[0][2] * way[0] - whole[0][0] * way[1]
      const found = Array.from({ length: pieces }, (_, k) => {
        const t = end(k + 0.5)
        const place = (d: number) => [t * way[0] - (off + d) * way[1], t * way[1] + (off + d) * way[0]] as const
        // Half of a thick wall, or past a pier.
        const [left, right] = [1, -1].map((by) => floors.at(...place(0.6 * by)) || floors.at(...place(1.2 * by)))
        const by = Number.isNaN(left) ? (Number.isNaN(right) ? 0 : -1) : 1
        const foot = by < 0 ? right : left
        return { by, both: !Number.isNaN(left + right), foot, ceiling: by && topAt(...place(0.6 * by)) + 0.02 }
      })
      let rest: Point[] = whole
      for (let k = 0, first = 0; k < pieces && rest.length > 2; k++) {
        const [now, next] = [found[first], found[k + 1]]
        const same = next && next.by === now.by && next.both === now.both
        if (same && (!now.by || Math.abs(next.foot - now.foot) + Math.abs(next.ceiling - now.ceiling) < 0.05)) continue
        const [piece, further] = next ? split(rest, (p) => end(k + 1) - along(p)) : [rest, []]
        first = k + 1
        rest = further
        if (piece.length < 3) continue
        const [above, below] = now.by ? split(piece, ([, y]) => y - now.foot) : [[], piece]
        const [inner, over] = split(above, ([, y]) => now.ceiling - y)
        if (now.both) {
          paint(below)
          paint(over)
          continue
        }
        paint(piece)
        if (sheet) continue
        const lining = inner.map(([x, y, z]): Spot => [x - way[1] * 0.03 * now.by, y, z + way[0] * 0.03 * now.by])
        if (lining.length > 2) faces.put('walls', lining, 'plaster')
      }
    }
  })
}

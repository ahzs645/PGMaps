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
/** Rooms' own walls and slabs that show in the closed exterior. The floors have better ones. */
const isInside = (material: string) => material === 'plaster'

/** A pane lies this close to the wall that it is a window of. */
const PROUD = 0.2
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

/** Takes the windows that `low` to `high` touches out of the walls they are drawn on, or that are `proud` of them. */
export function openWalls(faces: readonly Face[], low: number, high: number, proud = PROUD) {
  const panes = faces.filter(
    (f) => f.way && isGlass(f.material) && f.high > low && f.low < high && f.high - f.low > 0.2 && f.to - f.from > 0.15,
  )
  const seen = new Set<string>()
  /** By how far their walls are off the middle, to the metre. */
  const holes = new Map<number, Face[]>()
  for (const pane of panes) {
    const { way, off, from, to, low, high } = pane
    // Two triangles make a pane, and share its rectangle.
    const key = [way![0], off, from, to, low, high].map((v) => v.toFixed(2)).join()
    if (seen.has(key)) continue
    seen.add(key)
    const metre = Math.round(off)
    for (const near of [metre - 1, metre, metre + 1]) {
      const list = holes.get(near)
      if (list) list.push(pane)
      else holes.set(near, [pane])
    }
  }
  return faces.map((wall) => {
    if (!wall.way || isGlass(wall.material) || isBar(wall.material) || wall.high < low || wall.low > high)
      return [wall.shape]
    const { way } = wall
    let rest = [wall.shape]
    for (const hole of holes.get(Math.round(wall.off)) ?? []) {
      if (
        hole.to < wall.from + 0.02 ||
        hole.from > wall.to - 0.02 ||
        hole.high < wall.low + 0.02 ||
        hole.low > wall.high - 0.02 ||
        Math.abs(hole.off - wall.off) > proud ||
        Math.abs(hole.way![0] * way[0] + hole.way![1] * way[1]) < 0.9995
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
  shell.forEach(({ material, way, high, low: under, step }, i) => {
    const glass = isGlass(material)
    const part = glass ? 'outside-glass' : 'outside'
    if (!way || glass || step || isBar(material) || high < low || under > most) {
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
        const lining = inner.map(([x, y, z]): Spot => [x - way[1] * 0.03 * now.by, y, z + way[0] * 0.03 * now.by])
        if (lining.length > 2) faces.put('walls', lining, 'plaster')
      }
    }
  })
}

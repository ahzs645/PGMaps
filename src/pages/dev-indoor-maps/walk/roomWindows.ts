/**
 * What the drawings leave out of the walls between rooms: windows, wide openings that they close, and the ceilings of
 * rooms that stand in a taller hall. From `room-windows.json`, in metres on the plan and over the floor. No DOM, no map.
 */
import type { Collector, Spot } from './indoorFaces'
import type { Window } from './indoorShell'

/** How a window looks from its foot to its head. The rest between two rails is glass. */
export interface WindowStyle {
  low: number
  high: number
  /** What its frame, posts and rails are made of. Without it there is no glass: it is an opening in the wall. */
  frame?: string
  /** An opening whose glass is in `indoor-halls.json`: the map draws it as a window. */
  glazed?: boolean
  /** The heights of the rails across it. */
  rails?: number[]
  /** Solid boards from one height to another, the lowest first, and what they are made of. */
  panels?: [from: number, to: number, material: string][]
}
/** Its two ends on the plan, its style, and how far from the first end its posts stand. */
export type RoomWindow = [x0: number, z0: number, x1: number, z1: number, style: string, ...posts: number[]]
/**
 * What the drawing has as walls that end lower than the storey: a room with a ceiling of its own in a taller hall, or a
 * large table. As triangles on the plan, x and z of each corner.
 */
export interface Lid {
  what: string
  height: number
  triangles: number[][]
  /** What a table is made of. A room has a ceiling. */
  table?: string
  /** The outline of a table's base, where that stands back under the top. Without it the table is closed down to the floor. */
  base?: number[][]
  /** Nothing lies on its walls: one looks down into it from the floors above, as into the coffee shop of Building 10. */
  open?: boolean
}
export interface RoomWindows {
  styles: Record<string, WindowStyle>
  floors: Record<string, RoomWindow[] | undefined>
  lids: Record<string, Lid[] | undefined>
}

const BAR = 0.05
const DEEP = 0.1
/** A wall of the room itself stands this far over its edge at most, and one of a table. */
const [EDGE, TABLE] = [0.5, 0.1]

/** The windows of a floor, each with the height that it stands on. */
export function windowsOn({ floors, styles }: RoomWindows, floor: string, slab: (x: number, z: number) => number) {
  return (floors[floor] ?? []).flatMap(([x0, z0, x1, z1, name, ...posts]) => {
    const foot = slab((x0 + x1) / 2, (z0 + z1) / 2)
    return Number.isNaN(foot) ? [] : [{ a: [x0, z0], b: [x1, z1], posts, foot, style: styles[name] }]
  })
}
export type StandingWindow = ReturnType<typeof windowsOn>[number]

/** The same as `windowsOf` has the outside windows, to cut the walls with. */
export function holeOf({ a, b, foot, style }: StandingWindow): Window {
  const run = Math.hypot(b[0] - a[0], b[1] - a[1])
  let way: [number, number] = [(b[0] - a[0]) / run, (b[1] - a[1]) / run]
  if (way[0] < 0 || (way[0] === 0 && way[1] < 0)) way = [-way[0], -way[1]]
  const along = [a, b].map(([x, z]) => x * way[0] + z * way[1])
  return {
    way,
    off: a[1] * way[0] - a[0] * way[1],
    from: Math.min(...along),
    to: Math.max(...along),
    low: foot + style.low,
    high: foot + style.high,
    // Some walls are drawn twice, a few degrees apart.
    loose: true,
  }
}

/** Whether a window stands at a place, from under this height to over it. */
export function goesPast({ a, b, foot, style }: StandingWindow, [x, z]: readonly [number, number], height: number) {
  const run = Math.hypot(b[0] - a[0], b[1] - a[1])
  const [u, w] = [(b[0] - a[0]) / run, (b[1] - a[1]) / run]
  const along = (x - a[0]) * u + (z - a[1]) * w
  const off = Math.abs((z - a[1]) * u - (x - a[0]) * w)
  return along > 0 && along < run && off < 0.3 && foot + style.low < height - 1 && foot + style.high > height + 0.05
}

/** The frame, the posts, the rails, the boards and the glass. */
export function addWindow(faces: Collector, { a, b, posts, foot, style }: StandingWindow) {
  const { low, high, frame, rails = [], panels = [] } = style
  const run = Math.hypot(b[0] - a[0], b[1] - a[1])
  const [u, w] = [(b[0] - a[0]) / run, (b[1] - a[1]) / run]
  const spot = (along: number, up: number, across = 0): Spot => [
    a[0] + along * u - across * w,
    foot + up,
    a[1] + along * w + across * u,
  ]
  /** A bar from one corner to the other as one looks at the window, with its four long sides. */
  const bar = (s0: number, s1: number, y0: number, y1: number, material: string) => {
    const d = DEEP / 2
    for (const side of [d, -d])
      faces.put('halls', [spot(s0, y0, side), spot(s1, y0, side), spot(s1, y1, side), spot(s0, y1, side)], material)
    const level = s1 - s0 > y1 - y0
    for (const [p, q] of level
      ? [
          [spot(s0, y0, d), spot(s1, y0, d)],
          [spot(s0, y1, d), spot(s1, y1, d)],
        ]
      : [
          [spot(s0, y0, d), spot(s0, y1, d)],
          [spot(s1, y0, d), spot(s1, y1, d)],
        ]) {
      const back = ([x, y, z]: Spot): Spot => [x + DEEP * w, y, z - DEEP * u]
      faces.put('halls', [p, q, back(q), back(p)], material)
    }
  }
  if (frame) {
    bar(0, run, low, low + BAR, frame)
    bar(0, run, high - BAR, high, frame)
    for (const y of rails) bar(BAR, run - BAR, y - BAR / 2, y + BAR / 2, frame)
    for (const s of [BAR / 2, run - BAR / 2, ...posts]) bar(s - BAR / 2, s + BAR / 2, low + BAR, high - BAR, frame)
  }
  const glass = (y0: number, y1: number) => {
    if (frame && y1 > y0) faces.put('glass', [spot(0, y0), spot(run, y0), spot(run, y1), spot(0, y1)], 'indoor-glass')
  }
  let from = low
  for (const [y0, y1, material] of panels) {
    glass(from, y0)
    // Between the two faces of its frame.
    if (frame) faces.put('halls', [spot(0, y0), spot(run, y0), spot(run, y1), spot(0, y1)], material)
    else bar(0, run, y0, y1, material)
    from = y1
  }
  glass(from, high)
}

/** Whether a place is in a triangle on the plan, or this close to it. */
function inTriangle([ax, az, bx, bz, cx, cz]: readonly number[], x: number, z: number, by: number) {
  const turn = Math.sign((bx - ax) * (cz - az) - (bz - az) * (cx - ax)) || 1
  return [
    [ax, az, bx, bz],
    [bx, bz, cx, cz],
    [cx, cz, ax, az],
  ].every(([px, pz, qx, qz]) => {
    const run = Math.hypot(qx - px, qz - pz) || 1
    return (turn * ((qx - px) * (z - pz) - (qz - pz) * (x - px))) / run > -by
  })
}
/** The lid over a place, if the wall there belongs to it. */
export const lidOver = (lids: readonly Lid[], x: number, z: number, by = EDGE) =>
  lids.find(({ triangles }) => triangles.some((shape) => inTriangle(shape, x, z, by)))
/**
 * Whether the piece of a wall at a place, which looks along `out`, is the drawing's side of a table: inside the table or
 * looking away from it. The face of a wall that a table stands against looks at the table.
 */
export const sideOfTable = (tables: readonly Lid[], x: number, z: number, [ox, oz]: readonly number[]) =>
  !!lidOver(tables, x, z, -0.03) ||
  (!!lidOver(tables, x, z, TABLE) && !lidOver(tables, x + ox * 0.25, z + oz * 0.25, TABLE))
/** The sides of a triangle that no other one of the same table has. */
export function outerEdges(of: readonly number[], triangles: readonly number[][]) {
  const edges = ([ax, az, bx, bz, cx, cz]: readonly number[]) => [
    [ax, az, bx, bz],
    [bx, bz, cx, cz],
    [cx, cz, ax, az],
  ]
  const key = ([px, pz, qx, qz]: readonly number[]) => [`${px} ${pz}`, `${qx} ${qz}`].sort().join(' ')
  const all = triangles.flatMap(edges).map(key)
  return edges(of).filter((edge) => all.filter((one) => one === key(edge)).length === 1)
}

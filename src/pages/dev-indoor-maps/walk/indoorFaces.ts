/** Gathers the faces of the first-person view's inside and turns them into the parts of `part.ts`. No DOM, no map. */
import { GRID, planMetres } from '../indoorMaterials'
import { indoorColour, indoorRow, indoorTable } from '../indoorPalette'
import type { Venue } from '../mapFloors'
import { mainFrame } from './outdoors'
import type { Part } from './part'
import { campusSpot, frameOf } from './venueFrames'

/** The drawing's own metres: x, up from Floor 1 (`zeroOf` in `storeys.ts`), z. */
export type Spot = readonly [number, number, number]
type Rgb = readonly [number, number, number]

/** Twice the area of a triangle that nobody sees, square metres: 3 mm by 3 mm. The drawings have thousands. */
const SPECK = 2e-5
/** Twice the area of a triangle. */
const areaOf = (a: Spot, b: Spot, c: Spot) => {
  const [ux, uy, uz, vx, vy, vz] = [b[0] - a[0], b[1] - a[1], b[2] - a[2], c[0] - a[0], c[1] - a[1], c[2] - a[2]]
  return Math.hypot(uy * vz - uz * vy, uz * vx - ux * vz, ux * vy - uy * vx)
}

/** How much light a face gets. The map lights the same materials this way, but it never looks up at one. */
const lightOf = (nx: number, ny: number, nz: number, up: boolean) =>
  Math.abs(ny) > 0.75 ? (up ? 1 : 0.9) : 0.86 + 0.1 * nx * nx - 0.08 * nz * nz

/** A list of numbers that grows, three at a time. */
function numbers() {
  let [list, count] = [new Float32Array(30000), 0]
  return {
    push(a: number, b: number, c: number) {
      if (count + 3 > list.length) {
        const more = new Float32Array(2 * list.length)
        more.set(list)
        list = more
      }
      list[count++] = a
      list[count++] = b
      list[count++] = c
    },
    all: () => list.slice(0, count),
  }
}
type Numbers = ReturnType<typeof numbers>

/** `zero` is what the heights count from, over the sea. */
export function collector(venue: Venue, zero: number, dark: boolean) {
  const [[ox, oz], ax, down] = [campusSpot(venue, [0, 0]), campusSpot(venue, [1, 0]), campusSpot(venue, [0, 1])]
  const [xx, xz, zx, zz] = [ax[0] - ox, ax[1] - oz, down[0] - ox, down[1] - oz]
  const turn = planMetres(frameOf(venue), venue === 'main' ? GRID : 0).map((v) => v * mainFrame.metre)
  const seen = new Map<string, { row: number; rgb: Rgb }>()
  const materialOf = (name: string) => {
    let known = seen.get(name)
    if (!known) {
      const [r, g, b] = indoorColour(name, dark)
      seen.set(name, (known = { row: indoorRow(name), rgb: [r, g, b] }))
    }
    return known
  }
  const lists = new Map<string, { at: Numbers; tint: Numbers; face: Numbers; ones: number[] }>()
  /**
   * A flat face by its corners. `up` is false for what is only seen from below. `place` is where each corner is on the
   * material, for what has a grain of its own, such as a post whose boards run up it. `one` is its seat (`Part.ones`).
   */
  function put(
    part: string,
    corners: readonly Spot[],
    material: string | { row: number; rgb: Rgb },
    up = true,
    place?: readonly (readonly [number, number])[],
    one?: number,
  ) {
    let list = lists.get(part)
    if (!list) lists.set(part, (list = { at: numbers(), tint: numbers(), face: numbers(), ones: [] }))
    const { row, rgb } = typeof material === 'string' ? materialOf(material) : material
    const [a, b, c] = corners
    const [ux, uy, uz, vx, vy, vz] = [b[0] - a[0], b[1] - a[1], b[2] - a[2], c[0] - a[0], c[1] - a[1], c[2] - a[2]]
    const [p, y, q] = [uy * vz - uz * vy, uz * vx - ux * vz, ux * vy - uy * vx]
    const size = Math.hypot(p, y, q)
    if (!(size > 1e-7)) return
    // Turned with the drawing, which stands almost straight.
    const [x, z] = [p * xx + q * zx, p * xz + q * zz]
    const light = lightOf(x / size, y / size, z / size, up) / 255
    const [red, green, blue] = [Math.min(1, rgb[0] * light), Math.min(1, rgb[1] * light), Math.min(1, rgb[2] * light)]
    const level = Math.abs(y / size) > 0.75
    const run = Math.hypot(x, z) || 1
    // Along a wall whichever way round its corners are, so the joints of its two triangles meet.
    let [tx, tz] = [z / run, -x / run]
    if (tx < 0 || (tx === 0 && tz < 0)) [tx, tz] = [-tx, -tz]
    for (let k = 1; k + 1 < corners.length; k++) {
      if (areaOf(a, corners[k], corners[k + 1]) < SPECK) continue
      if (one !== undefined) list.ones.push(one)
      for (let n = 0; n < 3; n++) {
        const at = n && k + n - 1
        const [cx, py, cz] = corners[at]
        /** East, up over the sea and south. */
        const [px, pz] = [ox + cx * xx + cz * zx, oz + cx * xz + cz * zz]
        list.at.push(px, py + zero, pz)
        list.tint.push(red, green, blue)
        if (place) list.face.push(...place[at], row)
        else if (level) list.face.push(turn[0] * px + turn[2] * pz, turn[1] * px + turn[3] * pz, row)
        else list.face.push(px * tx + pz * tz, py + zero, row)
      }
    }
  }
  /** `passed` are the ones that one walks through. */
  const parts = (clear: Record<string, number>, passed: readonly string[] = []): Part[] =>
    [...lists].map(([id, { at, tint, face, ones }]) => ({
      id,
      positions: at.all(),
      colours: tint.all(),
      lit: true,
      surface: { values: face.all(), table: indoorTable },
      ...(ones.length && { ones: Uint16Array.from(ones) }),
      ...(clear[id] && { clear: clear[id] }),
      ...(passed.includes(id) && { passed: true as const }),
    }))
  return { put, parts }
}
export type Collector = ReturnType<typeof collector>

/** The sides that only one of some flat faces has. */
export function outline(shapes: readonly (readonly Spot[])[]) {
  const edges = new Map<string, [Spot, Spot] | undefined>()
  const key = ([x, , z]: Spot) => Math.round(x * 100) + ' ' + Math.round(z * 100)
  for (const shape of shapes)
    shape.forEach((a, i) => {
      const b = shape[(i + 1) % shape.length]
      const [p, q] = [key(a), key(b)]
      const id = p < q ? p + ' ' + q : q + ' ' + p
      edges.set(id, edges.has(id) ? undefined : [a, b])
    })
  return [...edges.values()].filter((edge) => edge !== undefined)
}

export type Edge = readonly [Spot, Spot]
/** The wall before and the wall after each one, round the top that they are the sides of. */
export function neighbours(edges: readonly Edge[]) {
  const key = ([x, , z]: Spot) => Math.round(x * 1000) + ' ' + Math.round(z * 1000)
  const [starts, stops] = [0, 1].map((n) => new Map(edges.map((edge) => [key(edge[n]), edge])))
  return ([a, b]: Edge) => [stops.get(key(a)), starts.get(key(b))] as const
}

/** A step in a wall that is only two drawings that do not quite meet, metres. */
export const SLIP = 0.02
/**
 * Walls without the steps of a centimetre or so: the walls on both sides of one meet in its middle. Left out, a step is a
 * slit that shows the back of the wall's other side, and drawn it is a line in another light.
 */
export function welded(edges: readonly Edge[]) {
  const key = ([x, , z]: Spot) => Math.round(x * 1000) + ' ' + Math.round(z * 1000)
  const moved = new Map<string, readonly [number, number]>()
  const slips = new Set<Edge>()
  const nextTo = neighbours(edges)
  for (const edge of edges) {
    const [a, b] = edge
    const [before, after] = nextTo(edge)
    // Of a round post with short sides, every second one stays.
    if (Math.hypot(b[0] - a[0], b[2] - a[2]) >= SLIP || moved.has(key(a)) || moved.has(key(b))) continue
    // An end on the face of another wall stays on it.
    if (!before && !after) continue
    const at = !before ? 0 : !after ? 1 : 0.5
    const meet = [a[0] + at * (b[0] - a[0]), a[2] + at * (b[2] - a[2])] as const
    moved.set(key(a), meet).set(key(b), meet)
    slips.add(edge)
  }
  const at = (spot: Spot): Spot => {
    const to = moved.get(key(spot))
    return to ? [to[0], spot[1], to[1]] : spot
  }
  return edges.flatMap((edge): Edge[] => (slips.has(edge) ? [] : [[at(edge[0]), at(edge[1])]]))
}

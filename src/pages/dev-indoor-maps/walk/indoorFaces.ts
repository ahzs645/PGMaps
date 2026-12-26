/** Gathers the faces of the first-person view's inside and turns them into the parts of `part.ts`. No DOM, no map. */
import ground from '../campus-ground.json'
import { GRID, indoorColour, indoorRow, indoorTable, planMetres } from '../indoorMaterials'
import type { Frame } from '../mapFloors'
import type { Part } from './part'

/** The drawing's own metres: x, up from Floor 1, z. */
export type Spot = readonly [number, number, number]
type Rgb = readonly [number, number, number]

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

export function collector(frame: Frame, dark: boolean) {
  const [zero, ax, down] = [frame.put(0, 0, 0), frame.put(1, 0, 0), frame.put(0, 1, 0)]
  const [xx, xz] = [(ax[0] - zero[0]) / frame.metre, (ax[1] - zero[1]) / frame.metre]
  const [zx, zz] = [(down[0] - zero[0]) / frame.metre, (down[1] - zero[1]) / frame.metre]
  const [ox, oz] = [zero[0] / frame.metre, zero[1] / frame.metre]
  const turn = planMetres(frame, GRID).map((v) => v * frame.metre)
  const seen = new Map<string, { row: number; rgb: Rgb }>()
  const materialOf = (name: string) => {
    let known = seen.get(name)
    if (!known) {
      const [r, g, b] = indoorColour(name, dark)
      seen.set(name, (known = { row: indoorRow(name), rgb: [r, g, b] }))
    }
    return known
  }
  const lists = new Map<string, { at: Numbers; tint: Numbers; face: Numbers }>()
  /** A flat face by its corners. `up` is false for what is only seen from below. */
  function put(part: string, corners: readonly Spot[], material: string | { row: number; rgb: Rgb }, up = true) {
    let list = lists.get(part)
    if (!list) lists.set(part, (list = { at: numbers(), tint: numbers(), face: numbers() }))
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
    for (let k = 1; k + 1 < corners.length; k++)
      for (let n = 0; n < 3; n++) {
        const [cx, py, cz] = corners[n && k + n - 1]
        /** East, up over the sea and south. */
        const [px, pz] = [ox + cx * xx + cz * zx, oz + cx * xz + cz * zz]
        list.at.push(px, py + ground.floor1, pz)
        list.tint.push(red, green, blue)
        if (level) list.face.push(turn[0] * px + turn[2] * pz, turn[1] * px + turn[3] * pz, row)
        else list.face.push(px * tx + pz * tz, py + ground.floor1, row)
      }
  }
  const parts = (clear: Record<string, number>): Part[] =>
    [...lists].map(([id, { at, tint, face }]) => ({
      id,
      positions: at.all(),
      colours: tint.all(),
      lit: true,
      surface: { values: face.all(), table: indoorTable },
      ...(clear[id] && { clear: clear[id] }),
    }))
  return { put, parts }
}
export type Collector = ReturnType<typeof collector>

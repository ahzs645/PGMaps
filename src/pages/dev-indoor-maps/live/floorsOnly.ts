/**
 * A floor's drawing without what is not a part of that floor. The campus map stands a floor among its buildings, so
 * the drawing also has the roofs, the skylights and the railings of the courtyards below it. Here a floor is on its
 * own, and those would hang in the air beside it. No DOM and no map.
 */
import type { FloorScene } from '../mapFloors'
import { drawingColours } from '../presentation'
import { codeAt, shownBytes, trianglesOf } from './roomFill'

/** Metres to a square of the grid. */
const SQUARE = 0.5
/** Squares round a floor that are still its own: its walls and railings, and the wall to the next room. */
const BESIDE = 1
/** Metres across the narrow way of a slab. */
const SLAB = 0.4
/** Square metres: a hallway smaller than this is a scrap, and a hole smaller than this is a stairwell or a void. */
const HALLWAY = 12
const HOLE = 420
/** Square metres: a slab that stands off the floor and is smaller than this is a roof. */
const ROOF = 30
/** What a square has on it. A higher one wins. */
const [SLABS, STAIRS, HALLWAYS, ROOMS] = [1, 2, 3, 4]

type Covers = (x: number, y: number) => boolean
/** By the points of the drawing, which its other versions share. */
const covers = new WeakMap<Float32Array, Covers>()
/** Whether a floor that `floorsOnly` made has something at a place in its frame. */
export const isOver = (scene: FloorScene, x: number, y: number) => covers.get(scene.positions)?.(x, y) ?? false

export function floorsOnly(scene: FloorScene, dark: boolean): FloorScene {
  const { positions: p, colours, indices, depth = 0, common, plain, frame, rooms } = scene
  // The frame is in metres but for its scale, and turned. A grid can be turned too.
  const scale = 1 / (frame.metre * SQUARE)
  const [low, high] = [
    [Infinity, Infinity],
    [-Infinity, -Infinity],
  ]
  for (const i of indices)
    for (const k of [0, 1]) {
      const v = p[3 * i + k] * scale
      if (v < low[k]) low[k] = v
      if (v > high[k]) high[k] = v
    }
  const [ox, oy] = low.map((v) => Math.floor(v) - BESIDE - 2)
  const [wide, tall] = [Math.ceil(high[0]) - ox + BESIDE + 3, Math.ceil(high[1]) - oy + BESIDE + 3]
  const size = wide * tall
  const squareOf = (x: number, y: number) => Math.floor(y * scale - oy) * wide + Math.floor(x * scale - ox)

  const floor = new Uint8Array(size)
  function lay(ax: number, ay: number, bx: number, by: number, cx: number, cy: number, kind: number) {
    const area = (bx - ax) * (cy - ay) - (by - ay) * (cx - ax)
    if (!area) return
    const from = squareOf(Math.min(ax, bx, cx), Math.min(ay, by, cy))
    const to = squareOf(Math.max(ax, bx, cx), Math.max(ay, by, cy))
    for (let row = Math.floor(from / wide); row <= Math.floor(to / wide); row++)
      for (let column = from % wide; column <= to % wide; column++) {
        const [x, y] = [(column + 0.5 + ox) / scale, (row + 0.5 + oy) / scale]
        const u = ((bx - ax) * (y - ay) - (by - ay) * (x - ax)) / area
        const v = ((cx - bx) * (y - by) - (cy - by) * (x - bx)) / area
        const w = ((ax - cx) * (y - cy) - (ay - cy) * (x - cx)) / area
        if (u >= 0 && v >= 0 && w >= 0) {
          const at = row * wide + column
          if (floor[at] < kind) floor[at] = kind
        }
      }
  }
  /** Wide enough to stand on, which the top of a wall or of a railing is not. */
  function isSlab(a: number, b: number, c: number) {
    const [abx, aby, acx, acy] = [p[b] - p[a], p[b + 1] - p[a + 1], p[c] - p[a], p[c + 1] - p[a + 1]]
    const longest = Math.max(Math.hypot(abx, aby), Math.hypot(acx, acy), Math.hypot(acx - abx, acy - aby))
    return Math.abs(abx * acy - aby * acx) > SLAB * frame.metre * longest
  }
  for (const id of rooms.keys()) {
    const triangles = trianglesOf(scene, id)
    for (let i = 0; i + 2 < triangles.length; i += 3) {
      const [a, b, c] = [triangles[i], triangles[i + 1], triangles[i + 2]]
      lay(a[0], a[1], b[0], b[1], c[0], c[1], ROOMS)
    }
  }
  const kinds = new Map<number, number>()
  const { walkway, stairs, treads } = drawingColours
  const bytes = shownBytes([stairs, treads, walkway], dark)
  for (const [i, kind] of [STAIRS, STAIRS, HALLWAYS].entries()) kinds.set(codeAt(bytes, 3 * i), kind)
  for (let i = depth; i < plain; i += 3) {
    const [a, b, c] = [3 * indices[i], 3 * indices[i + 1], 3 * indices[i + 2]]
    const kind = kinds.get(codeAt(colours, a)) ?? (isSlab(a, b, c) ? SLABS : 0)
    if (!kind) continue
    lay(p[a], p[a + 1], p[b], p[b + 1], p[c], p[c + 1], kind)
  }

  const square = SQUARE * SQUARE
  const list = new Int32Array(size)
  /** Each part of the grid that hangs together where `inside` is true: its squares are the first `count` of `list`. */
  function eachPart(inside: (at: number) => boolean, found: (count: number, open: boolean) => void) {
    const seen = new Uint8Array(size)
    for (let start = 0; start < size; start++) {
      if (seen[start] || !inside(start)) continue
      let [count, open] = [1, false]
      list[0] = start
      seen[start] = 1
      for (let i = 0; i < count; i++) {
        const at = list[i]
        const [column, row] = [at % wide, Math.floor(at / wide)]
        // The edge of the grid is clear of the drawing.
        if (!column || !row || column === wide - 1 || row === tall - 1) {
          open = true
          continue
        }
        for (const next of [at - 1, at + 1, at - wide, at + wide]) {
          if (seen[next] || !inside(next)) continue
          seen[next] = 1
          list[count++] = next
        }
      }
      found(count, open)
    }
  }
  const some = (count: number, test: (at: number) => boolean) => {
    for (let i = 0; i < count; i++) if (test(list[i])) return true
    return false
  }

  // A small roof can stand against a wall. A slab of the floor itself runs on into a room or a hallway.
  const own = floor.slice()
  eachPart(
    (at) => floor[at] === SLABS,
    (count) => {
      const meets = (at: number) => [at - 1, at + 1, at - wide, at + wide].some((next) => floor[next] > SLABS)
      if (count * square < ROOF && !some(count, meets)) for (let i = 0; i < count; i++) own[list[i]] = 0
    },
  )
  const joined = new Uint8Array(size)
  for (let at = 0; at < size; at++)
    if (own[at])
      for (let dy = -BESIDE; dy <= BESIDE; dy++) joined.fill(1, at + dy * wide - BESIDE, at + dy * wide + BESIDE + 1)
  const kept = new Uint8Array(size)
  const keep = (count: number) => {
    for (let i = 0; i < count; i++) kept[list[i]] = 1
  }
  eachPart(
    (at) => joined[at] === 1,
    (count) => {
      let hallway = 0
      for (let i = 0; i < count; i++) if (own[list[i]] === HALLWAYS) hallway++
      if (hallway * square >= HALLWAY || some(count, (at) => own[at] === ROOMS)) keep(count)
    },
  )
  // A void in the building, with the stairs that go up through it.
  eachPart(
    (at) => !kept[at],
    (count, open) => {
      if (!open && count * square < HOLE) keep(count)
    },
  )

  covers.set(p, (x, y) => {
    const [column, row] = [Math.floor(x * scale - ox), Math.floor(y * scale - oy)]
    return column >= 0 && row >= 0 && column < wide && row < tall && kept[row * wide + column] === 1
  })

  const next = new Uint32Array(indices.length)
  const ends = [depth, common, plain, indices.length]
  let write = 0
  const [, commonEnd, plainEnd] = ends.map((end, part) => {
    for (let i = part ? ends[part - 1] : 0; i < end; i += 3) {
      const [a, b, c] = [3 * indices[i], 3 * indices[i + 1], 3 * indices[i + 2]]
      // The deck, which only hides what is under it, stays whole.
      if (part && !kept[squareOf((p[a] + p[b] + p[c]) / 3, (p[a + 1] + p[b + 1] + p[c + 1]) / 3)]) continue
      next[write++] = indices[i]
      next[write++] = indices[i + 1]
      next[write++] = indices[i + 2]
    }
    return write
  })
  return {
    ...scene,
    indices: next.slice(0, write),
    common: commonEnd,
    plain: plainEnd,
  }
}

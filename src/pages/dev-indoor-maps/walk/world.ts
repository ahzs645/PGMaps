/**
 * The outdoors of the first-person view as lists that can go from a worker to the page and on to the graphics card
 * without a copy. No DOM.
 */
import type { CampusMark } from '../campusMarks'
import { closedDoors } from '../closedBuildings'
import type { CampusCurbs } from '../curbPieces'
import type { FencedArea } from '../fencePieces'
import type { Paving } from '../groundLines'
import type { CampusTrees } from '../treePieces'
import type { Walking } from '../walking'
import {
  groundBox,
  groundParts,
  metres,
  placeOf,
  standingParts,
  walkGround,
  type GroundFiles,
  type Shapes,
  type WalkGround,
} from './outdoors'
import type { Storey } from '../mapFloors'
import { indoorWays, type IndoorWay } from './indoorWays'
import { waysIn } from './ways'
import { groundPaint } from './groundPaint'
import { streetLamps } from './lamps'
import { footholds, type Footholds } from './footing'
import type { Part } from './part'
import { solids, type Solid } from './solid'

export interface WorldFiles extends GroundFiles {
  shapes: Shapes
  network: Walking
  materials: typeof import('../buildingMaterials')
  /** `campus-paving.json` and `campus-site.json`. */
  paving: Paving
  site: unknown
  marks: readonly CampusMark[]
  fences: readonly FencedArea[]
  curbs: CampusCurbs
  trees: CampusTrees
}
/** A tree: x, height of its foot, z, its own height and radius in metres, and 1 a conifer, 2 a broadleaf. */
export const TREE_FIELDS = 6
export interface World {
  parts: Solid[]
  footholds: Footholds
  trees: Float32Array
  /** The doors of the main buildings, for going in. */
  doors: IndoorWay[]
  /** The glass of each street light and help phone, as `lamps.ts` has them. */
  lamps: Float32Array
  posts?: Posts
}

/** The bare ground as an engine takes it: a height a metre, row by row from the south-west, NaN where not surveyed. */
export interface Posts {
  /** The middle of the square, x and z. */
  middle: readonly [number, number]
  half: number
  heights: Float32Array
  /** Where nothing grows wild, as squares in metres east and north of the middle: west, south, east, north of each. */
  bare: Float32Array
}
/** Half of an engine's square of ground, which is longer than the survey. */
const HALF = 768
/** What an engine clothes in its own plants. The rest, mown lawns too, is laid over it, and there its ground gives way. */
const WILD = 'woods'
const GIVES = 0.09

function posts(ground: WalkGround, parts: readonly Part[]): Posts {
  const [a, b] = groundBox
  const middle = [Math.round((a[0] + b[0]) / 2), Math.round((a[1] + b[1]) / 2)] as const
  const side = 2 * HALF + 1
  const heights = new Float32Array(side * side)
  for (let row = 0; row < side; row++)
    for (let column = 0; column < side; column++) {
      const [x, z] = [middle[0] - HALF + column, middle[1] + HALF - row]
      heights[row * side + column] = x < a[0] || x > b[0] || z < a[1] || z > b[1] ? NaN : ground.at(placeOf(x, z))
    }
  const given = new Uint8Array(heights.length)
  for (const { ground: kind, positions: p } of parts) {
    if (!kind || kind === WILD) continue
    for (let i = 0; i < p.length; i += 9) {
      const xs = [p[i], p[i + 3], p[i + 6]]
      const zs = [p[i + 2], p[i + 5], p[i + 8]]
      for (let x = Math.ceil(Math.min(...xs) - 1.4); x <= Math.max(...xs) + 1.4; x++)
        for (let z = Math.ceil(Math.min(...zs) - 1.4); z <= Math.max(...zs) + 1.4; z++) {
          const at = (middle[1] + HALF - z) * side + x - middle[0] + HALF
          if (given[at] || !beside(x, z, xs, zs, 1.4)) continue
          given[at] = 1
          heights[at] -= GIVES
        }
    }
  }
  return { middle, half: HALF, heights, bare: squares(given, side) }
}
/** The marked posts as few squares, a metre of ground round each post. */
export function squares(marked: Uint8Array, side: number) {
  const out: number[] = []
  let open = new Map<number, number>()
  for (let row = 0; row < side; row++) {
    const next = new Map<number, number>()
    for (let column = 0; column < side; column++) {
      if (!marked[row * side + column]) continue
      const from = column
      while (column + 1 < side && marked[row * side + column + 1]) column++
      const key = from * side + column
      const at = open.get(key) ?? out.length
      if (at === out.length) out.push(from - HALF - 0.5, row - HALF - 0.5, column - HALF + 0.5, 0)
      out[at + 3] = row - HALF + 0.5
      next.set(key, at)
    }
    open = next
  }
  return Float32Array.from(out)
}
/** Whether a point is in a triangle or no more than `far` from one of its sides. */
function beside(x: number, z: number, xs: number[], zs: number[], far: number) {
  let sides = 0
  for (let k = 0; k < 3; k++) {
    const n = (k + 1) % 3
    const [dx, dz] = [xs[n] - xs[k], zs[n] - zs[k]]
    sides += Math.sign(dx * (z - zs[k]) - dz * (x - xs[k]))
    const t = Math.min(1, Math.max(0, ((x - xs[k]) * dx + (z - zs[k]) * dz) / (dx * dx + dz * dz || 1)))
    if (Math.hypot(x - xs[k] - t * dx, z - zs[k] - t * dz) <= far) return true
  }
  return Math.abs(sides) === 3
}

const floors: readonly Storey[] = ['B', '1', '2', '3', '4', '11-1', '14-2']

/** `engine` adds what only an engine needs. */
export function buildWorld(files: WorldFiles, { dark = false, engine = false } = {}): World {
  const ground = walkGround(files)
  const doors = JSON.parse(closedDoors(files.network))
  const trees: number[] = []
  for (const [lng, lat, height, radius, kind] of files.trees.trees) {
    const foot = ground.at([lng, lat])
    if (Number.isNaN(foot)) continue
    const [x, z] = metres.at([lng, lat])
    trees.push(x, foot, z, height, radius, kind || (height > 5 * radius ? 1 : 2))
  }
  const drawn: Part[] = [
    ...groundParts(ground, files.shapes, 'real', dark, groundPaint(files.shapes, files.paving, files.site, metres.at)),
    ...standingParts(ground, { ...files, doors, trees: undefined }, dark),
  ]
  const parts = solids(drawn)
  return {
    parts,
    footholds: footholds(parts),
    trees: new Float32Array(trees),
    lamps: streetLamps(ground, files.marks),
    doors: floors.flatMap((floor) => waysIn(floor, indoorWays(files.network, floor))),
    ...(engine && { posts: posts(ground, drawn) }),
  }
}

/** Every list of numbers in a world, for handing it over. */
export function buffersOf(value: unknown, found = new Set<ArrayBuffer>()): ArrayBuffer[] {
  if (ArrayBuffer.isView(value)) found.add(value.buffer as ArrayBuffer)
  else if (value && typeof value === 'object') for (const one of Object.values(value)) buffersOf(one, found)
  return [...found]
}

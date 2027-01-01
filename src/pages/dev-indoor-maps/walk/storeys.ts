/**
 * How high the storeys are. The main buildings' floor drawings stand 3 m apart over Floor 2; the closed buildings and
 * the photographs of the halls have their true heights. All in metres. No DOM and no map.
 *
 * Someone on a floor stands on its drawing, as on the map. So what is really `drop` higher is drawn that much lower.
 */
import { buildings } from '../buildingMaterials'
import ground from '../campus-ground.json'
import { storeyElevation, venueOf, type Storey } from '../mapFloors'
import { holds } from '../shellSurfaces'
import storeys from '../wall-storeys.json'
import type { Spot } from './indoorFaces'

/** How thick a slab and its ceiling are taken to be. */
export const SLAB = 0.3
/** What the heights of a building count from, over the sea: Floor 1, or the lowest level of the other two buildings. */
export function zeroOf(storey: Storey) {
  const venue = venueOf(storey)
  return venue === 'main' ? ground.floor1 : storeyElevation(venue === '14' ? '14-1' : '11-1')
}
/** A floor's nominal slab over that. Floor 1's own drawing starts a metre under it. */
export const slabOf = (storey: Storey) => (storey === '1' ? 0 : storeyElevation(storey) - zeroOf(storey))
/** The floors of the building that a floor is in, from the lowest up. */
export const storeysWith = (storey: Storey): readonly Storey[] =>
  (({ main: ['B', '1', '2', '3', '4'], '14': ['14-1', '14-2', '14-3'], '11': ['11-1', '11-2'] }) as const)[
    venueOf(storey)
  ]

/** The photographs put the floors of Buildings 09 and 10 this far apart (docs/indoor-maps.md). */
const PHOTOGRAPHED = 4.05
const outline = (id: string) => buildings.find((building) => building.id === id)!.outline!
const photographed = [
  { ring: outline('10'), first: 1 },
  { ring: outline('09'), first: -1 },
]
const blocks = storeys.map(({ building, floors, ring }) => ({ building, ring, floors: floors.map((mm) => mm / 1000) }))
const order: readonly Storey[] = ['1', '2', '3', '4']
/** Which of some outlines a place is in. Looked up once for each metre of the plan. */
function finder<T extends { ring: number[][] }>(items: readonly T[]) {
  const boxes = items.map((item) => {
    const [xs, zs] = [0, 1].map((k) => item.ring.map((point) => point[k]))
    return { item, box: [Math.min(...xs), Math.max(...xs), Math.min(...zs), Math.max(...zs)] }
  })
  const seen = new Map<number, T | undefined>()
  return (x: number, z: number) => {
    const [i, j] = [Math.round(x), Math.round(z)]
    const key = (i + 5000) * 10000 + j + 5000
    if (!seen.has(key)) {
      const near = boxes.filter(({ box }) => i >= box[0] && i <= box[1] && j >= box[2] && j <= box[3])
      seen.set(key, near.find(({ item }) => holds(item.ring, i, j))?.item)
    }
    return seen.get(key)
  }
}
const blockAt = finder(blocks)
const photographedAt = finder(photographed)

/** Where a building has no storeys of its own on record, it goes down with the others. */
const usual: Partial<Record<Storey, number>> = { '3': 1.5, '4': 3.1 }

/** How far the closed buildings, and so the outdoors, go down for someone on a floor: here, or as a rule. */
export function outdoorsDrop(floor: Storey, x?: number, z?: number) {
  if (venueOf(floor) !== 'main') return 0
  const n = order.indexOf(floor)
  const here = x !== undefined && z !== undefined
  // Building 09's own floors are lower than the drawing's.
  if (n < 2) return here && photographedAt(x, z)?.first === -1 ? storeyDrop(floor, x, z) : 0
  const block = here ? blockAt(x, z) : undefined
  // Building 06's Floor 3 is drawn at its own height, above the others.
  if (block?.building === '06' && n === 2) return 0
  const height = block?.floors[n - 1]
  return height === undefined ? (usual[floor] ?? 0) : height - slabOf(floor)
}
/**
 * About how high a floor is at a place of its drawing, over the sea: where to look for what someone set down there
 * stands on. From the others' height, those in Building 06 were put on Floor 2.
 */
export function standsAt(floor: Storey, x: number, z: number) {
  const block = floor === '3' ? blockAt(x, z) : undefined
  return zeroOf(floor) + (block?.building === '06' ? block.floors[1] : slabOf(floor))
}
/** The same for the storeys inside. */
export function storeyDrop(floor: Storey, x: number, z: number) {
  const n = order.indexOf(floor)
  if (n === 0 || venueOf(floor) !== 'main') return 0
  const known = photographedAt(x, z)
  if (known && (n > 0 || known.first < 0)) return known.first + n * PHOTOGRAPHED - slabOf(floor)
  if (n < 0) return 0
  const block = blockAt(x, z)
  if (!block || (block.building === '06' && n > 1)) return 0
  const height = block.floors[n - 1]
  return height === undefined ? 0 : height - slabOf(floor)
}

/**
 * How far what is on the drawing of `name` is from where that has it, for someone on `floor`. With a height, for what is
 * between two storeys: the drawings' flights rise 3 m, so they are drawn out to the storeys' true height.
 */
export function flightShift(floor: Storey, name: Storey, x: number, z: number, y?: number) {
  const of = (storey: Storey) => (storey === floor ? 0 : storeyDrop(storey, x, z) - storeyDrop(floor, x, z))
  const own = of(name)
  // Floor 1 of Buildings 09 and 10 is a metre from the others'.
  const level = (storey: Storey) => (storey === '1' && photographedAt(x, z)?.first) || slabOf(storey)
  const [slab, all] = [level(name), storeysWith(name)]
  if (y === undefined || Math.abs(y - slab) < 0.05) return own
  const next = all[all.indexOf(name) + (y > slab ? 1 : -1)]
  if (!next) return own
  const share = Math.min(1, (y - slab) / (level(next) - slab))
  return own + share * (of(next) - own)
}

/** One height for each cell of the plan, such as the slab under it. */
export const CELL = 0.4
/** The plan's middle is near the main buildings' own. In cells, from the middle to a side. */
const [WIDE, LONG] = [300, 510]
export interface HeightGrid {
  add(face: readonly Spot[], keep: 'low' | 'high'): void
  at(x: number, z: number): number
  has(x: number, z: number): boolean
  set(x: number, z: number, height: number): void
  each(visit: (x: number, z: number, height: number) => void): void
  round(reach: number, wide?: number): HeightGrid
  gaps(): HeightGrid
  size(): number
}
const ROW = 2 * LONG
const scratch = [new Float32Array(2 * WIDE * ROW), new Float32Array(2 * WIDE * ROW)]
/** Along a row or a column: every cell with one within `by`, or only those with all of them. The plan's edge is empty. */
function sweep(from: Float32Array, to: Float32Array, by: number, step: number, all: boolean) {
  to.fill(NaN)
  for (let n = 0; n < from.length; n++) {
    const height = from[n]
    if (Number.isNaN(height)) continue
    let k = -by
    if (all) while (k <= by && !Number.isNaN(from[n + k * step])) k++
    else for (; k <= by; k++) to[n + k * step] = height
    if (all && k > by) to[n] = height
  }
}
export const heightGrid = () => gridOf(new Float32Array(2 * WIDE * ROW).fill(NaN))
function gridOf(cells: Float32Array): HeightGrid {
  const place = (i: number, j: number) =>
    i < -WIDE || i >= WIDE || j < -LONG || j >= LONG ? -1 : (i + WIDE) * ROW + j + LONG
  const at = (x: number, z: number) => cells[place(Math.floor(x / CELL), Math.floor(z / CELL))] ?? NaN
  return {
    /** Takes a level or sloping face. The lowest height stays, or the highest. */
    add([a, b, c], keep) {
      const size = (b[0] - a[0]) * (c[2] - a[2]) - (c[0] - a[0]) * (b[2] - a[2])
      if (Math.abs(size) < 1e-6) return
      const [x0, x1] = [Math.min(a[0], b[0], c[0]), Math.max(a[0], b[0], c[0])]
      const slopeX = ((b[1] - a[1]) * (c[2] - a[2]) - (c[1] - a[1]) * (b[2] - a[2])) / size
      const slopeZ = ((b[0] - a[0]) * (c[1] - a[1]) - (c[0] - a[0]) * (b[1] - a[1])) / size
      for (let i = Math.floor(x0 / CELL); i <= x1 / CELL; i++) {
        // The face along the middle of a row of cells, or as near to it as the face comes.
        const x = Math.min(x1, Math.max(x0, (i + 0.5) * CELL))
        let [z0, z1] = [Infinity, -Infinity]
        for (let k = 0; k < 3; k++) {
          const p = k === 0 ? a : k === 1 ? b : c
          const q = k === 0 ? b : k === 1 ? c : a
          if (x < Math.min(p[0], q[0]) || x > Math.max(p[0], q[0])) continue
          const z = p[0] === q[0] ? p[2] : p[2] + ((q[2] - p[2]) * (x - p[0])) / (q[0] - p[0])
          z0 = Math.min(z0, z)
          z1 = Math.max(z1, z)
        }
        // The cells with their middle in it. A sliver goes to the one that it is in, so that plates have no holes.
        let [from, to] = [Math.ceil(z0 / CELL - 0.5), Math.floor(z1 / CELL - 0.5)]
        if (to < from) from = to = Math.floor((z0 + z1) / 2 / CELL)
        for (let j = from; j <= to; j++) {
          const z = Math.min(z1, Math.max(z0, (j + 0.5) * CELL))
          const height = a[1] + slopeX * (x - a[0]) + slopeZ * (z - a[2])
          const n = place(i, j)
          if (n >= 0 && !(keep === 'low' ? height >= cells[n] : height <= cells[n])) cells[n] = height
        }
      }
    },
    /** NaN where there is none. */
    at,
    /** The cells within `reach` of any cell of this that is in the middle of a square of `wide` cells. */
    round(reach, wide = 0) {
      const [one, two] = scratch
      let from = cells
      if (wide) {
        sweep(from, one, wide, ROW, true)
        sweep(one, two, wide, 1, true)
        from = two
      }
      sweep(from, one, reach, ROW, false)
      const spread = new Float32Array(cells.length)
      sweep(one, spread, reach, 1, false)
      return gridOf(spread)
    },
    /** The cells between two of this, each with the lower one's height. */
    gaps() {
      const between = heightGrid()
      this.round(1).each((x, z) => {
        if (!Number.isNaN(at(x, z))) return
        for (const [k, l] of [
          [1, 0],
          [0, 1],
          [1, 1],
          [1, -1],
        ]) {
          const height = Math.min(at(x + k * CELL, z + l * CELL), at(x - k * CELL, z - l * CELL))
          if (!Number.isNaN(height)) between.set(x, z, height)
        }
      })
      return between
    },
    each(visit) {
      for (let n = 0; n < cells.length; n++)
        if (!Number.isNaN(cells[n]))
          visit((Math.floor(n / ROW) - WIDE + 0.5) * CELL, ((n % ROW) - LONG + 0.5) * CELL, cells[n])
    },
    set(x, z, height) {
      const n = place(Math.floor(x / CELL), Math.floor(z / CELL))
      if (n >= 0) cells[n] = height
    },
    has: (x, z) => !Number.isNaN(at(x, z)),
    size: () => cells.reduce((sum, height) => (Number.isNaN(height) ? sum : sum + 1), 0),
  }
}

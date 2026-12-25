/**
 * Smooth surfaces and sections of an estimate, in place of its cells. Free of DOM access.
 * No surface leaves the gap between the cell centres it passes between: smoothing changes how the
 * estimate looks, not where it is.
 */
import type { GradeModel } from './estimate'
import { across, fromMiddle, type Point, type Slice } from './geometry'

export interface Shell {
  positions: Float32Array
  /** Evened out between neighbours, so that the steps of the cells do not show as pits in the light. */
  normals: Float32Array
  /** Three for each triangle, facing out. */
  indices: Uint32Array
}

/** An estimate's cells by place. */
export interface GradeField {
  cell: number
  /** Whole-cell steps east, up and south; undefined with no estimate there. */
  at: (i: number, j: number, k: number) => number | undefined
  /** Each cell's steps east, up and south, and its grade. */
  cells: readonly (readonly [i: number, j: number, k: number, grade: number])[]
}

const SMOOTHINGS = 8
const LIGHT_SMOOTHINGS = 6
/** Cells each way from the model's origin: 2^17, so three fit one exact number. */
const HALF = 2 ** 16
const SPAN = 2 * HALF
const keyOf = (i: number, j: number, k: number) => ((i + HALF) * SPAN + (j + HALF)) * SPAN + (k + HALF)

/** The eight cells of a block, as steps from its lowest. */
const BLOCK = Array.from({ length: 8 }, (_, corner) => [corner & 1, (corner >> 1) & 1, corner >> 2] as const)

/** From the key of a block's lowest cell to the key of each. */
const STEPS = BLOCK.map(([i, j, k]) => (i * SPAN + j) * SPAN + k)

/** Whether some of a block's cells, one bit for each, all touch by their faces. */
function together(some: number): boolean {
  let reached = some & -some
  for (let pass = 0; pass < 3; pass++)
    for (let corner = 0; corner < 8; corner++)
      if (reached & (1 << corner)) for (const axis of [1, 2, 4]) reached |= some & (1 << (corner ^ axis))
  return reached === some
}
/** For each way a block can be filled, whether a surface through it is torn: its cells or its gaps meet at a corner only. */
const TORN = Array.from({ length: 256 }, (_, filled) => !together(filled) || !together(255 - filled))

/** The cells under the ground, where it is known. */
export function gradeField(
  { cell, cells }: GradeModel,
  groundAt?: (east: number, south: number) => number,
): GradeField {
  const known = new Map<number, number>()
  const kept: [number, number, number, number][] = []
  const middle = (step: number) => (step + 0.5) * cell
  // An unknown height is NaN, and hides nothing.
  const inAir = (i: number, j: number, k: number) => !!groundAt && middle(j) > groundAt(middle(i), middle(k))
  const keep = (i: number, j: number, k: number, grade: number) => {
    if (inAir(i, j, k)) return
    known.set(keyOf(i, j, k), grade)
    kept.push([i, j, k, grade])
  }
  for (let at = 0; at < cells.length; at += 4)
    keep(placeOf(cells[at], cell), placeOf(cells[at + 1], cell), placeOf(cells[at + 2], cell), cells[at + 3])
  return { cell, cells: kept, at: (i, j, k) => known.get(keyOf(i, j, k)) }
}

/** The cell whose middle is at a coordinate. */
const placeOf = (metres: number, cell: number) => Math.round(metres / cell - 0.5)

/** For each axis, the two others in the order that turns right-handed about it. */
const TURNS = [
  [1, 2],
  [2, 0],
  [0, 1],
] as const

/**
 * What is estimated at `least` or more, as closed surfaces (surface nets): one corner between each eight
 * cell middles that the edge passes through, joined round each pair of cells that it parts. A thin
 * rich layer at a slant to the cells is mended first, or it would be full of pinholes.
 */
export function shellOf(field: GradeField, least: number): Shell {
  const { cell } = field
  const drawn = new Set<number>()
  const places: (readonly [number, number, number])[] = []
  for (const [i, j, k, grade] of field.cells)
    if (grade >= least) {
      drawn.add(keyOf(i, j, k))
      places.push([i, j, k])
    }
  const joins = mended(field, drawn, places)
  const inside = (key: number) => drawn.has(key) || joins.has(key)
  const corners = new Map<number, number>()
  const positions: number[] = []
  /** The lowest cell of the eight round each corner. */
  const homes: number[] = []
  const indices: number[] = []

  const cornerAt = (i: number, j: number, k: number) => {
    const key = keyOf(i, j, k)
    const known = corners.get(key)
    if (known !== undefined) return known
    const sum = [0, 0, 0]
    let crossings = 0
    for (let axis = 0; axis < 3; axis++)
      for (let side = 0; side < 4; side++) {
        const from = [0, 0, 0]
        from[TURNS[axis][0]] = side & 1
        from[TURNS[axis][1]] = side >> 1
        const one = [i + from[0], j + from[1], k + from[2]] as const
        const two = [one[0] + Number(axis === 0), one[1] + Number(axis === 1), one[2] + Number(axis === 2)] as const
        const keys = [keyOf(...one), keyOf(...two)]
        if (inside(keys[0]) === inside(keys[1])) continue
        const [a, b] = [field.at(...one), field.at(...two)]
        // Next to a cell with no estimate, or a cell put in to join two, the edge is half way: no grade says where.
        const unweighed = a === undefined || b === undefined || keys.some((each) => joins.has(each))
        from[axis] = unweighed ? 0.5 : (least - a) / (b - a)
        for (let part = 0; part < 3; part++) sum[part] += from[part]
        crossings++
      }
    const index = positions.length / 3
    corners.set(key, index)
    homes.push(i, j, k)
    positions.push(i + sum[0] / crossings, j + sum[1] / crossings, k + sum[2] / crossings)
    return index
  }

  for (const place of places) {
    for (let axis = 0; axis < 3; axis++)
      for (const way of [1, -1]) {
        const beside: [number, number, number] = [...place]
        beside[axis] += way
        if (inside(keyOf(...beside))) continue
        const [u, v] = TURNS[axis]
        const quad = [
          [-1, -1],
          [0, -1],
          [0, 0],
          [-1, 0],
        ].map(([left, down]) => {
          const home: [number, number, number] = [...place]
          if (way < 0) home[axis] -= 1
          home[u] += left
          home[v] += down
          return cornerAt(...home)
        })
        const [a, b, c, d] = way > 0 ? quad : quad.reverse()
        indices.push(a, b, c, a, c, d)
      }
  }

  // Kept between a corner's own eight cells.
  const smooth = evened(Float32Array.from(positions), indices, SMOOTHINGS, (at, index) =>
    Math.min(homes[index] + 1, Math.max(homes[index], at)),
  )
  return {
    positions: smooth.map((at) => (at + 0.5) * cell),
    normals: unit(evened(facings(smooth, indices), indices, LIGHT_SMOOTHINGS)),
    indices: Uint32Array.from(indices),
  }
}

/**
 * Cells to add to those drawn so that no block of eight is torn: the richest first, and only ones that touch a
 * drawn cell. Adds them to `places` too.
 */
function mended(field: GradeField, drawn: ReadonlySet<number>, places: (readonly [number, number, number])[]) {
  const added = new Set<number>()
  /** Blocks known to be whole, by their lowest cell. */
  const whole = new Set<number>()
  const has = (key: number) => drawn.has(key) || added.has(key)
  // The list grows as it is read: a cell put in can tear the blocks round it.
  for (const [x, y, z] of places)
    for (const [left, down, back] of BLOCK) {
      const [i, j, k] = [x - left, y - down, z - back]
      const lowest = keyOf(i, j, k)
      if (whole.has(lowest)) continue
      whole.add(lowest)
      const keys = STEPS.map((step) => lowest + step)
      let filled = keys.reduce((bits, key, corner) => (has(key) ? bits | (1 << corner) : bits), 0)
      if (!TORN[filled] || !keys.some((key) => drawn.has(key))) continue
      const cells = BLOCK.map(([di, dj, dk]) => [i + di, j + dj, k + dk] as const)
      const grades = cells.map((cell) => field.at(...cell) ?? -1)
      while (TORN[filled]) {
        let richest = -1
        for (let corner = 0; corner < 8; corner++)
          if (!(filled & (1 << corner)) && (richest < 0 || grades[corner] > grades[richest])) richest = corner
        filled |= 1 << richest
        added.add(keys[richest])
        places.push(cells[richest])
        for (const step of STEPS) whole.delete(keys[richest] - step)
      }
    }
  return added
}

/** Which way the surface faces at each corner. */
function facings(at: Float32Array, indices: readonly number[]): Float32Array {
  const sum = new Float32Array(at.length)
  for (let first = 0; first < indices.length; first += 3) {
    const [a, b, c] = [indices[first] * 3, indices[first + 1] * 3, indices[first + 2] * 3]
    for (let part = 0; part < 3; part++) {
      const [u, v] = TURNS[part]
      const turn = (at[b + u] - at[a + u]) * (at[c + v] - at[a + v]) - (at[b + v] - at[a + v]) * (at[c + u] - at[a + u])
      for (const corner of [a, b, c]) sum[corner + part] += turn
    }
  }
  return unit(sum)
}

function unit(vectors: Float32Array): Float32Array {
  for (let at = 0; at < vectors.length; at += 3) {
    const length = Math.hypot(vectors[at], vectors[at + 1], vectors[at + 2]) || 1
    for (let part = 0; part < 3; part++) vectors[at + part] /= length
  }
  return vectors
}

/** Three numbers for each corner, each moved half way to the mean of the corners it joins. */
function evened(
  from: Float32Array,
  indices: readonly number[],
  passes: number,
  held: (value: number, index: number) => number = (value) => value,
): Float32Array {
  let now = from
  for (let pass = 0; pass < passes; pass++) {
    const sum = new Float32Array(now.length)
    const joined = new Uint16Array(now.length / 3)
    for (let at = 0; at < indices.length; at += 3)
      for (let side = 0; side < 3; side++) {
        const one = indices[at + side]
        const other = indices[at + ((side + 1) % 3)]
        // Every line is in two triangles, once each way, so each corner meets each neighbour once.
        for (let part = 0; part < 3; part++) sum[one * 3 + part] += now[other * 3 + part]
        joined[one]++
      }
    now = now.map((at, index) => {
      const mean = sum[index] / joined[Math.floor(index / 3)]
      return held((at + mean) / 2, index)
    })
  }
  return now
}

/** The grade at a point by its eight nearest cells, or NaN where most of their weight has no estimate. */
export function gradeBetween(field: GradeField, east: number, up: number, south: number): number {
  const { cell } = field
  const x = east / cell - 0.5
  const y = up / cell - 0.5
  const z = south / cell - 0.5
  const [i, j, k] = [Math.floor(x), Math.floor(y), Math.floor(z)]
  let weights = 0
  let sum = 0
  for (let corner = 0; corner < 8; corner++) {
    const [di, dj, dk] = [corner & 1, (corner >> 1) & 1, corner >> 2]
    const grade = field.at(i + di, j + dj, k + dk)
    if (grade === undefined) continue
    const weight = (di ? x - i : 1 - x + i) * (dj ? y - j : 1 - y + j) * (dk ? z - k : 1 - z + k)
    weights += weight
    sum += weight * grade
  }
  return weights >= 0.5 ? sum / weights : NaN
}

const MOST_PIXELS = 40_000

export interface Section {
  columns: number
  rows: number
  /** For each pixel, row by row from the bottom: 0 below the first grade, then which of them it reaches. */
  classes: Uint8Array
  /** The bottom corner that rows and columns start from. */
  origin: Point
  /** Level, the way the columns go. */
  along: Point
  width: number
  height: number
}

/** The estimate where the middle of a slice cuts it, or null where it cuts none. */
export function sectionOf(field: GradeField, slice: Slice, grades: readonly number[]): Section | null {
  const { cell } = field
  const facing = across(slice)
  const along: Point = [facing[2], 0, -facing[0]]
  let [left, right, low, high] = [Infinity, -Infinity, Infinity, -Infinity]
  for (const [i, j, k, grade] of field.cells) {
    const point: Point = [(i + 0.5) * cell, (j + 0.5) * cell, (k + 0.5) * cell]
    if (!(grade >= grades[0]) || Math.abs(fromMiddle(slice, point)) > cell) continue
    const place = point[0] * along[0] + point[2] * along[2]
    left = Math.min(left, place - cell)
    right = Math.max(right, place + cell)
    low = Math.min(low, point[1] - cell)
    high = Math.max(high, point[1] + cell)
  }
  if (left > right) return null
  const [width, height] = [right - left, high - low]
  const pixel = Math.max(cell / 6, Math.sqrt((width * height) / MOST_PIXELS))
  const [columns, rows] = [Math.ceil(width / pixel), Math.ceil(height / pixel)]
  // The slice's middle, level, as far out from the origin of the metres.
  const out = -fromMiddle(slice, [0, 0, 0])
  const origin: Point = [facing[0] * out + along[0] * left, low, facing[2] * out + along[2] * left]
  const classes = new Uint8Array(columns * rows)
  for (let row = 0; row < rows; row++)
    for (let column = 0; column < columns; column++) {
      const away = ((column + 0.5) / columns) * width
      const up = low + ((row + 0.5) / rows) * height
      const grade = gradeBetween(field, origin[0] + along[0] * away, up, origin[2] + along[2] * away)
      classes[row * columns + column] = grades.filter((least) => grade >= least).length
    }
  return { columns, rows, classes, origin, along, width, height }
}

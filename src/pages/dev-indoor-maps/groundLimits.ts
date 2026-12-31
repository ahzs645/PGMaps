/**
 * How low and how high the ground may be round the buildings: `campus-grade.bin`, read (`groundGrade.ts` has what for).
 * No map here, so a worker can use it.
 */
import { gunzipSync } from 'fflate'

/** Half a metre a cell, from the north-west corner. */
export const gradeGrid = {
  west: -122.8188,
  north: 53.896,
  step: [0.5 / 65_700, 0.5 / 111_300],
  columns: 1350,
  rows: 1950,
  /** Metres that a packed zero centimetres stands for. Zero itself means no limit. */
  base: 700,
} as const

/** The lowest and the highest the ground may be in each cell, packed as centimetres over `base`. */
export interface Grade {
  low: Uint16Array
  high: Uint16Array
}

/**
 * What a cell is likely to hold: the plane through the three before it, or else its neighbour, or the last height.
 * `campus-grade.bin` keeps only how far each cell is from this, which on even ground is next to nothing.
 */
export function likely(cells: Uint16Array, i: number, last: number) {
  const { columns } = gradeGrid
  const [left, up, corner] = [i % columns ? cells[i - 1] : 0, cells[i - columns] || 0, cells[i - columns - 1] || 0]
  return left && up && corner ? left + up - corner : left || up || last
}

/** One limit out of its packing: the low bytes of the cells, then the high ones. `other` is a limit much like it. */
export function unpacked(bytes: Uint8Array, other?: Uint16Array) {
  const count = gradeGrid.columns * gradeGrid.rows
  if (bytes.length !== count * 2) throw Error('The campus grade does not match its grid.')
  const cells = new Uint16Array(count)
  let last = 0
  for (let i = 0; i < count; i++) {
    const code = bytes[i] | (bytes[count + i] << 8)
    if (!code) continue
    // Odd codes are at or over what was likely, even ones under it.
    const off = code & 1 ? (code - 1) >> 1 : -(code >> 1)
    last = cells[i] = (other?.[i] || likely(cells, i, last)) + off
  }
  return cells
}

export function readGrade(packed: Uint8Array): Grade {
  const bytes = gunzipSync(packed)
  const low = unpacked(bytes.subarray(0, bytes.length / 2))
  return { low, high: unpacked(bytes.subarray(bytes.length / 2), low) }
}

/** One limit in a file of its own: `campus-floor-ground.bin`. */
export const readLimit = (packed: Uint8Array) => unpacked(gunzipSync(packed))

/** A limit between its cells, from those that have one. NaN where the nearest has none. */
export function limitAt(cells: Uint16Array, x: number, y: number) {
  const { columns, rows, base } = gradeGrid
  const i = Math.floor(x)
  const j = Math.floor(y)
  if (i < 0 || j < 0 || i + 1 >= columns || j + 1 >= rows) return NaN
  const at = j * columns + i
  const u = x - i
  const v = y - j
  if (!cells[at + (u < 0.5 ? 0 : 1) + (v < 0.5 ? 0 : columns)]) return NaN
  // Asked twice for each of a tile's 262,144 points, so it makes no lists.
  let sum = 0
  let weight = 0
  const add = (cell: number, share: number) => {
    if (!cell) return
    sum += share * cell
    weight += share
  }
  add(cells[at], (1 - u) * (1 - v))
  add(cells[at + 1], u * (1 - v))
  add(cells[at + columns], (1 - u) * v)
  add(cells[at + columns + 1], u * v)
  return base + sum / weight / 100
}

/** The ground at a place, moved within its limits. */
export function gradedHeight({ low, high }: Grade, lng: number, lat: number, height: number) {
  const { west, north, step } = gradeGrid
  const x = (lng - west) / step[0] - 0.5
  const y = (north - lat) / step[1] - 0.5
  const least = limitAt(low, x, y)
  const most = limitAt(high, x, y)
  if (height < least) height = least
  // Never over a sill or a terrace.
  return height > most ? most : height
}

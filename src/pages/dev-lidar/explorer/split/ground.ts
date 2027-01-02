/**
 * Height of the ground under a plot whose Z is still an elevation, from the lowest returns.
 *
 * Returns that the file marks as ground (class 2) are used alone when there are enough of them. Otherwise the lowest
 * return of each square metre stands for it, unless it is higher than the ground round it can be: then it is a crown
 * that no return got through. Squares without ground are filled from those round them.
 */
export interface Ground {
  /** West and south edge of the first cell, in the plot's metres. */
  x: number
  y: number
  width: number
  height: number
  cells: Float32Array<ArrayBuffer>
}

/** One class-2 return in this many square metres is enough to trust the file's own classes. */
const GROUND_SPACING_M2 = 16
/** Half widths, in metres, of the squares that low returns are compared over, and how steep the ground can be. */
const REACHES = [1, 3, 6, 10]
const STEEPEST = 0.5
/** Metres under everything round it, where a return is an error and not a hole in the ground. */
const TOO_LOW = 3

/** The lowest or highest value within `reach` cells each way, along rows and then columns. */
function extreme({ width, height, cells }: Ground, reach: number, pick: (a: number, b: number) => number) {
  const along = (from: Float32Array, length: number, lines: number, step: number, next: number) => {
    const to = new Float32Array(from.length)
    for (let line = 0; line < lines; line++)
      for (let i = 0; i < length; i++) {
        let value = from[line * next + i * step]
        for (let j = Math.max(0, i - reach); j <= Math.min(length - 1, i + reach); j++)
          value = pick(value, from[line * next + j * step])
        to[line * next + i * step] = value
      }
    return to
  }
  return along(along(cells, width, height, 1, width), height, width, width, 1)
}

/** Fill the empty cells from the nearest filled ones, then even out what was filled. */
function fill({ width, height, cells }: Ground) {
  const missing: number[] = []
  cells.forEach((v, i) => Number.isNaN(v) && missing.push(i))
  if (!missing.length || missing.length === cells.length) return
  const round = (i: number, each: (j: number) => void) => {
    const x = i % width
    if (x) each(i - 1)
    if (x < width - 1) each(i + 1)
    if (i >= width) each(i - width)
    if (i < width * (height - 1)) each(i + width)
  }
  for (let open = missing; open.length; ) {
    const filled = open.map((i) => {
      let sum = 0,
        n = 0
      round(i, (j) => {
        if (Number.isNaN(cells[j])) return
        sum += cells[j]
        n++
      })
      return n ? sum / n : NaN
    })
    open.forEach((i, k) => (cells[i] = filled[k]))
    open = open.filter((_, k) => Number.isNaN(filled[k]))
  }
  for (let pass = 0; pass < 20; pass++)
    for (const i of missing) {
      let sum = 0,
        n = 0
      round(i, (j) => {
        sum += cells[j]
        n++
      })
      cells[i] = sum / n
    }
}

export function findGround(positions: Float32Array, classes?: Uint8Array): Ground {
  let [west, south, east, north] = [Infinity, Infinity, -Infinity, -Infinity]
  let marked = 0
  for (let i = 0; i < positions.length; i += 3) {
    west = Math.min(west, positions[i])
    east = Math.max(east, positions[i])
    south = Math.min(south, positions[i + 1])
    north = Math.max(north, positions[i + 1])
    if (classes?.[i / 3] === 2) marked++
  }
  const x = Math.floor(west),
    y = Math.floor(south)
  const width = Math.floor(east) - x + 1,
    height = Math.floor(north) - y + 1
  const cells = new Float32Array(width * height).fill(NaN)
  const ground = { x, y, width, height, cells }
  const trusted = marked * GROUND_SPACING_M2 >= cells.length
  for (let i = 0; i < positions.length; i += 3) {
    const own = classes?.[i / 3]
    // 7 and 18 are noise.
    if (trusted ? own !== 2 : own === 7 || own === 18) continue
    const k = (Math.floor(positions[i + 1]) - y) * width + Math.floor(positions[i]) - x
    if (!(cells[k] <= positions[i + 2])) cells[k] = positions[i + 2]
  }
  if (!trusted) {
    // A lone return deep under the others would pull the ground down round it.
    fill(ground)
    const before = cells.slice()
    for (let i = 0; i < cells.length; i++) {
      const near: number[] = []
      for (let dy = -2; dy <= 2; dy++)
        for (let dx = -2; dx <= 2; dx++) {
          const [cx, cy] = [(i % width) + dx, Math.floor(i / width) + dy]
          if ((dx || dy) && cx >= 0 && cy >= 0 && cx < width && cy < height) near.push(before[cy * width + cx])
        }
      if (near.length && before[i] < Math.min(...near) - TOO_LOW) cells[i] = Math.min(...near)
    }
    const high = new Uint8Array(cells.length)
    for (const reach of REACHES) {
      const lowest = { ...ground, cells: extreme(ground, reach, Math.min) }
      const opened = extreme(lowest, reach, Math.max)
      cells.forEach((v, i) => {
        if (v - opened[i] > 0.2 + STEEPEST * Math.min(reach, 3)) high[i] = 1
      })
    }
    high.forEach((is, i) => is && (cells[i] = NaN))
  }
  fill(ground)
  return ground
}

/** Between the middles of the four nearest cells. */
export function groundAt({ x, y, width, height, cells }: Ground, east: number, north: number) {
  const within = (v: number, most: number) => Math.max(0, Math.min(most - 1, v))
  const u = within(east - x - 0.5, width),
    v = within(north - y - 0.5, height)
  const [i, j] = [Math.floor(u), Math.floor(v)]
  const [a, b] = [Math.min(i + 1, width - 1), Math.min(j + 1, height - 1)]
  const [s, t] = [u - i, v - j]
  return (
    (cells[j * width + i] * (1 - s) + cells[j * width + a] * s) * (1 - t) +
    (cells[b * width + i] * (1 - s) + cells[b * width + a] * s) * t
  )
}

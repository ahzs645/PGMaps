/** Finds trees on a 1 m grid of canopy heights. No DOM and no file reading: the builder and the tests hand it grids. */
export type Grid = { width: number; height: number; cells: Float32Array }

export type FindOptions = {
  /** Metres a top has to stand above the ground. */
  minHeight: number
  /** Stretches how far a top has to be the highest thing around it. */
  reach: number
  /** Spread, in cells, of the smoothing that keeps one twig from being a top. 0 for none. */
  smooth: number
}
export const USUAL: FindOptions = { minHeight: 3, reach: 1, smooth: 0.8 }

/** A tree's crown grows out to here at most, in metres. */
const WIDEST = 12
const LOWEST = 2
const SHARE_OF_TOP = 0.4

/** Taller trees have wider crowns, so their tops are looked for further apart. */
const radiusFor = (height: number) => (height < 10 ? 1.5 : height < 20 ? 2.5 : 3.5)

const NEXT = [-1, 0, 1].flatMap((dy) => [-1, 0, 1].map((dx) => [dx, dy])).filter(([dx, dy]) => dx || dy)

/** Each cell of the canopy averaged with the eight round it, the nearer ones counting more. */
function smoothed({ width, height, cells }: Grid, spread: number): Grid {
  if (!spread) return { width, height, cells }
  const weigh = (far: number) => Math.exp(-far / (2 * spread * spread))
  const even = cells.map((own, i) => {
    if (!(own >= LOWEST)) return own
    let [sum, weights] = [own, 1]
    for (const [dx, dy] of NEXT) {
      const [x, y] = [(i % width) + dx, Math.floor(i / width) + dy]
      const other = cells[y * width + x]
      if (x < 0 || x >= width || y < 0 || y >= height || !(other >= 0)) continue
      sum += other * weigh(dx * dx + dy * dy)
      weights += weigh(dx * dx + dy * dy)
    }
    return sum / weights
  })
  return { width, height, cells: even }
}

/**
 * The cells that are the highest within their reach. A cell without a whole circle of heights round it is left out,
 * so a tree at the edge of the survey is not half counted. The first of equal cells stands for them.
 */
export function findTops(
  { width, height, cells }: Grid,
  blocked: Uint8Array,
  { minHeight, reach }: Pick<FindOptions, 'minHeight' | 'reach'>,
) {
  const circles = new Map<number, [number, number][]>()
  const circle = (radius: number) => {
    if (!circles.has(radius)) {
      const whole = Math.ceil(radius)
      const all: [number, number][] = []
      for (let dy = -whole; dy <= whole; dy++)
        for (let dx = -whole; dx <= whole; dx++)
          if ((dx || dy) && dx * dx + dy * dy <= radius * radius) all.push([dx, dy])
      circles.set(radius, all)
    }
    return circles.get(radius)!
  }
  const tops: number[] = []
  for (let y = 0; y < height; y++)
    for (let x = 0; x < width; x++) {
      const i = y * width + x
      const own = cells[i]
      if (!(own >= minHeight) || blocked[i]) continue
      const highest = circle(radiusFor(own) * reach).every(([dx, dy]) => {
        if (x + dx < 0 || x + dx >= width || y + dy < 0 || y + dy >= height) return false
        const j = i + dy * width + dx
        return cells[j] < own || (cells[j] === own && j > i)
      })
      if (highest) tops.push(i)
    }
  return tops
}

/**
 * Grows each top outwards and downwards over the canopy, the highest cell first, until it meets another crown, drops
 * under 2 m or two fifths of its top, or gets 12 m away. Each cell holds its tree's place in `tops`, -1 for none.
 */
export function growCrowns({ width, height, cells }: Grid, blocked: Uint8Array, tops: number[]) {
  const crown = new Int32Array(cells.length).fill(-1)
  // One queue for each 10 cm of height.
  const tallest = tops.reduce((most, i) => Math.max(most, cells[i]), 0)
  const queues: number[][] = Array.from({ length: Math.ceil(tallest * 10) + 1 }, () => [])
  tops.forEach((i, tree) => {
    crown[i] = tree
    queues[Math.floor(cells[i] * 10)].push(i)
  })
  for (let level = queues.length - 1; level >= 0; level--) {
    const queue = queues[level]
    for (let next = 0; next < queue.length; next++) {
      const i = queue[next]
      const tree = crown[i]
      const top = tops[tree]
      const [x, y] = [i % width, Math.floor(i / width)]
      for (const [dx, dy] of NEXT) {
        const [nx, ny] = [x + dx, y + dy]
        if (nx < 0 || nx >= width || ny < 0 || ny >= height) continue
        const j = ny * width + nx
        if (crown[j] >= 0 || blocked[j] || !(cells[j] >= Math.max(LOWEST, SHARE_OF_TOP * cells[top]))) continue
        if (Math.hypot(nx - (top % width), ny - Math.floor(top / width)) > WIDEST) continue
        crown[j] = tree
        // A cell higher than the one it was reached from waits its turn at this level.
        queues[Math.min(level, Math.floor(cells[j] * 10))].push(j)
      }
    }
  }
  return crown
}

export type Tree = {
  x: number
  y: number
  /** Metres above the ground. */
  height: number
  /** Width of a circle as large as the crown. */
  width: number
  /** The crown's cells. */
  cells: number[]
}

export function findTrees(grid: Grid, blocked: Uint8Array, options = USUAL): Tree[] {
  const even = smoothed(grid, options.smooth)
  const tops = findTops(even, blocked, options)
  const cells = tops.map((): number[] => [])
  growCrowns(even, blocked, tops).forEach((tree, i) => tree >= 0 && cells[tree].push(i))
  return tops.map((i, tree) => ({
    x: (i % grid.width) + 0.5,
    y: Math.floor(i / grid.width) + 0.5,
    height: cells[tree].reduce((most, cell) => Math.max(most, grid.cells[cell]), 0),
    width: 2 * Math.sqrt(cells[tree].length / Math.PI),
    cells: cells[tree],
  }))
}

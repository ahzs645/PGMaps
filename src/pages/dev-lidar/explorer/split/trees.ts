/**
 * Splits returns into separate trees from their positions alone.
 *
 * The plot is cut into small boxes. Each box counts the returns in and round it, and those higher up count for more, so
 * the middle of a crown near its top scores highest. Every box then joins the nearest box within reach that scores
 * higher, and that one joins the next, up to a box with nothing higher round it: one tree. (The idea is quick shift, by
 * Vedaldi and Soatto, 2008, with a reach that is taller than it is wide, as crowns are.) It needs no training and
 * knows nothing about trees but that, so crowns that touch can come out as one, and a wide crown as several.
 */
import { groundAt, type Ground } from './ground'

export interface SplitOptions {
  /** 1 suits conifers with crowns 3 to 4 m wide. Wider crowns need more. */
  spacing: number
  /** Metres above the ground that a tree has to reach. */
  minHeight: number
}
export const USUAL: SplitOptions = { spacing: 1, minHeight: 3 }

/** Sides of a box. */
const SIDE = 0.5
const TALL = 1
/** Spread of the count round a box, and how far a box looks for a better one. Metres, across and up. */
const SPREAD = [0.75, 2.5]
const REACH = [1.6, 6]
/** Returns under this stay out of every tree: ground, moss and shrubs. */
export const LOWEST = 1
const TALLEST = 120
/** Fewer returns than this do not make a tree. */
const FEWEST = 12
/** About 200 MB while it works. */
const MOST_BOXES = 20e6

export interface FoundTree {
  /** Under its highest return. */
  x: number
  y: number
  /** Metres above the ground. */
  height: number
  returns: number
}
/** Small enough to send between a worker and the page, and enough to tell the tree of any return. */
export interface Split {
  x: number
  y: number
  width: number
  depth: number
  levels: number
  /** The tree of each box, counted from 1, or 0. */
  boxes: Uint16Array<ArrayBuffer>
  /** Under Z that is not a height yet. */
  ground: Ground | null
  /** Tallest first. Tree 1 is the first. */
  trees: FoundTree[]
}

const aboveGround = (ground: Ground | null, x: number, y: number, z: number) =>
  ground ? z - groundAt(ground, x, y) : z

function spread(values: Float32Array, size: readonly number[], axis: number, sigma: number) {
  const reach = Math.ceil(2 * sigma)
  const weights = Array.from({ length: 2 * reach + 1 }, (_, i) => Math.exp(-((i - reach) ** 2) / (2 * sigma * sigma)))
  const step = [1, size[0], size[0] * size[1]][axis]
  const length = size[axis]
  const line = new Float32Array(length)
  for (let start = 0; start < values.length; start++) {
    if (Math.floor(start / step) % length) continue
    for (let i = 0; i < length; i++) line[i] = values[start + i * step]
    for (let i = 0; i < length; i++) {
      let sum = 0
      for (let j = Math.max(0, i - reach); j <= Math.min(length - 1, i + reach); j++)
        sum += line[j] * weights[j - i + reach]
      values[start + i * step] = sum
    }
  }
}

/** `within` keeps the trees whose highest return is in the circle, whole, and no others. */
export function splitTrees(
  positions: Float32Array,
  ground: Ground | null,
  { spacing, minHeight }: SplitOptions = USUAL,
  within?: { x: number; y: number; radius: number },
): Split {
  const count = positions.length / 3
  const heights = new Float32Array(count)
  let [west, south, east, north, top] = [Infinity, Infinity, -Infinity, -Infinity, 0]
  for (let i = 0; i < count; i++) {
    const [x, y, z] = positions.subarray(3 * i, 3 * i + 3)
    const h = aboveGround(ground, x, y, z)
    heights[i] = h
    if (!(h >= LOWEST && h < TALLEST)) continue
    west = Math.min(west, x)
    east = Math.max(east, x)
    south = Math.min(south, y)
    north = Math.max(north, y)
    top = Math.max(top, h)
  }
  const nothing = { x: 0, y: 0, width: 0, depth: 0, levels: 0, boxes: new Uint16Array(), ground, trees: [] }
  if (!top) return nothing
  const x = Math.floor(west / SIDE) * SIDE,
    y = Math.floor(south / SIDE) * SIDE
  const width = Math.floor((east - x) / SIDE) + 1,
    depth = Math.floor((north - y) / SIDE) + 1,
    levels = Math.floor(top / TALL) + 1
  const size = [width, depth, levels]
  const cells = width * depth * levels
  if (cells > MOST_BOXES) throw Error('This area is too large to split at once. Choose a spot instead.')
  const boxOf = (i: number) =>
    (Math.floor(heights[i] / TALL) * depth + Math.floor((positions[3 * i + 1] - y) / SIDE)) * width +
    Math.floor((positions[3 * i] - x) / SIDE)
  const counts = new Float32Array(cells)
  for (let i = 0; i < count; i++) if (heights[i] >= LOWEST && heights[i] < TALLEST) counts[boxOf(i)]++
  const filled: number[] = []
  const scores = new Float32Array(cells)
  for (let i = 0; i < cells; i++)
    if (counts[i]) {
      filled.push(i)
      // The root keeps a box that the scanner saw from nearby from outweighing a whole crown.
      scores[i] = Math.sqrt(counts[i])
    }
  spread(scores, size, 0, (SPREAD[0] * spacing) / SIDE)
  spread(scores, size, 1, (SPREAD[0] * spacing) / SIDE)
  spread(scores, size, 2, SPREAD[1] / TALL)
  for (let i = 0; i < cells; i++) scores[i] *= 1 + Math.floor(i / (width * depth)) * TALL

  const across = REACH[0] * spacing
  const [far, high] = [Math.ceil(across / SIDE), Math.ceil(REACH[1] / TALL)]
  const near: { dx: number; dy: number; dz: number; far: number }[] = []
  for (let dz = -high; dz <= high; dz++)
    for (let dy = -far; dy <= far; dy++)
      for (let dx = -far; dx <= far; dx++) {
        const away = Math.hypot((dx * SIDE) / across, (dy * SIDE) / across, (dz * TALL) / REACH[1])
        if (away > 0 && away <= 1) near.push({ dx, dy, dz, far: away })
      }
  near.sort((a, b) => a.far - b.far)
  const next = new Int32Array(cells).fill(-1)
  for (const i of filled) {
    const cx = i % width,
      cy = Math.floor(i / width) % depth,
      cz = Math.floor(i / (width * depth))
    next[i] = i
    for (const { dx, dy, dz } of near) {
      if (cx + dx < 0 || cx + dx >= width || cy + dy < 0 || cy + dy >= depth || cz + dz < 0 || cz + dz >= levels)
        continue
      const j = i + (dz * depth + dy) * width + dx
      // The first of equal boxes stands for them, or two could join each other.
      if (counts[j] && (scores[j] > scores[i] || (scores[j] === scores[i] && j < i))) {
        next[i] = j
        break
      }
    }
  }
  for (const i of filled) {
    let root = i
    while (next[root] !== root) root = next[root]
    for (let at = i; at !== root; ) {
      const after = next[at]
      next[at] = root
      at = after
    }
  }
  const byRoot = new Map<number, FoundTree>()
  for (let i = 0; i < count; i++) {
    const height = heights[i]
    if (!(height >= LOWEST && height < TALLEST)) continue
    const root = next[boxOf(i)]
    const tree = byRoot.get(root) ?? { x: 0, y: 0, height: 0, returns: 0 }
    tree.returns++
    if (height > tree.height) Object.assign(tree, { x: positions[3 * i], y: positions[3 * i + 1], height })
    byRoot.set(root, tree)
  }
  const kept = [...byRoot]
    .filter(
      ([, tree]) =>
        tree.height >= minHeight &&
        tree.returns >= FEWEST &&
        (!within || Math.hypot(tree.x - within.x, tree.y - within.y) <= within.radius),
    )
    .sort(([, a], [, b]) => b.height - a.height)
    .slice(0, 65535)
  const numbers = new Map(kept.map(([root], i) => [root, i + 1]))
  const boxes = new Uint16Array(cells)
  for (const i of filled) boxes[i] = numbers.get(next[i]) ?? 0
  return { x, y, width, depth, levels, boxes, ground, trees: kept.map(([, tree]) => tree) }
}

/**
 * The tree of every return, -1 for none. They need not be the returns that were split: a return in a box that had none
 * takes the tree of the box beside it.
 */
export function labelReturns(split: Split, positions: Float32Array) {
  const { x, y, width, depth, levels, boxes, ground } = split
  const labels = new Int32Array(positions.length / 3).fill(-1)
  const at = (cx: number, cy: number, cz: number) =>
    cx >= 0 && cx < width && cy >= 0 && cy < depth && cz >= 0 && cz < levels ? boxes[(cz * depth + cy) * width + cx] : 0
  for (let i = 0; i < labels.length; i++) {
    const [px, py, pz] = positions.subarray(3 * i, 3 * i + 3)
    const cx = Math.floor((px - x) / SIDE),
      cy = Math.floor((py - y) / SIDE)
    if (cx < -1 || cx > width || cy < -1 || cy > depth) continue
    const h = aboveGround(ground, px, py, pz)
    if (!(h >= LOWEST)) continue
    const cz = Math.floor(h / TALL)
    const tree =
      at(cx, cy, cz) ||
      at(cx, cy, cz - 1) ||
      at(cx, cy, cz + 1) ||
      at(cx - 1, cy, cz) ||
      at(cx + 1, cy, cz) ||
      at(cx, cy - 1, cz) ||
      at(cx, cy + 1, cz)
    if (tree) labels[i] = tree
  }
  return labels
}

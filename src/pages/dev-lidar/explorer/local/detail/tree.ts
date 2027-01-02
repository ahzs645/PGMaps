/**
 * An ordinary file's own order says nothing about place, so its remaining returns get a tree when it is opened.
 *
 * The rows are shuffled first. A node then keeps the first `NODE_RETURNS` of its rows, an even sample of its box, and
 * hands the others to its children, so a parent and its children add up and never repeat a return. A box is split in
 * half along every side that is at least half as long as the longest: four ways for a wide and flat survey, where an
 * octree's cubes would be far taller than the trees, and eight for a single tree.
 */
import type { Bounds } from '../../sceneData'
import type { DetailNode } from './source'

export const NODE_RETURNS = 30000
/** Identical coordinates cannot be split further. */
const MAX_DEPTH = 24

export interface TreeNode extends DetailNode {
  /** Where its own rows are in the order of the tree. */
  start: number
}

/** Repeatable, so a file always opens the same. */
export function shuffle(rows: Uint32Array, seed = 19870123) {
  for (let i = rows.length - 1; i > 0; i--) {
    seed ^= seed << 13
    seed ^= seed >>> 17
    seed ^= seed << 5
    const j = Math.floor(((seed >>> 0) * (i + 1)) / 4294967296)
    const row = rows[i]
    rows[i] = rows[j]
    rows[j] = row
  }
  return rows
}

/** Reorders `rows` in place. `read` writes a row's local XYZ. Parents come before their children. */
export function pointTree(
  rows: Uint32Array,
  read: (row: number, into: Float64Array | Float32Array) => void,
  capacity = NODE_RETURNS,
): TreeNode[] {
  const nodes: TreeNode[] = []
  const work = [{ start: 0, end: rows.length, depth: 0, parent: -1 }]
  const p = new Float64Array(3)
  for (let next = 0; next < work.length; next++) {
    const { start, end, depth, parent } = work[next]
    if (start === end) continue
    const box: Bounds = [Infinity, Infinity, Infinity, -Infinity, -Infinity, -Infinity]
    for (let i = start; i < end; i++) {
      read(rows[i], p)
      for (let axis = 0; axis < 3; axis++) {
        if (p[axis] < box[axis]) box[axis] = p[axis]
        if (p[axis] > box[axis + 3]) box[axis + 3] = p[axis]
      }
    }
    const sides = [0, 1, 2].map((axis) => box[axis + 3] - box[axis])
    const longest = Math.max(...sides)
    const leaf = end - start <= capacity || longest === 0 || depth >= MAX_DEPTH
    const index = nodes.length
    nodes.push({ box, count: leaf ? end - start : capacity, depth, parent, start })
    if (leaf) continue
    const split = sides.map((side) => side >= longest / 2)
    const middle = [0, 1, 2].map((axis) => (box[axis] + box[axis + 3]) / 2)
    const rest = rows.slice(start + capacity, end)
    const part = new Uint8Array(rest.length)
    const counts = new Uint32Array(9)
    for (let i = 0; i < rest.length; i++) {
      read(rest[i], p)
      let child = 0
      for (let axis = 0; axis < 3; axis++) if (split[axis] && p[axis] >= middle[axis]) child |= 1 << axis
      part[i] = child
      counts[child + 1]++
    }
    for (let child = 0; child < 8; child++) {
      const from = start + capacity + counts[child]
      counts[child + 1] += counts[child]
      work.push({ start: from, end: start + capacity + counts[child + 1], depth: depth + 1, parent: index })
    }
    const at = counts.slice(0, 8)
    for (let i = 0; i < rest.length; i++) rows[start + capacity + at[part[i]]++] = rest[i]
  }
  return nodes
}

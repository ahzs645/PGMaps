import type { PotreeFiles, Root } from './header'
import { intersectsColumn, type FocusBox } from './focus'

export const RECORD_BYTES = 22
export const NODE_POINTS = 250000
export const NODE_BYTES = 32 * 1024 * 1024
const MAX_POINTS = 750000
const MAX_BYTES = 64 * 1024 * 1024
const MAX_NODES = 256
const MAX_DEPTH = 8

type Bounds = Pick<Root, 'min' | 'max'>
export interface PointNode extends Bounds {
  mask: number
  start: number
  bytes: number
  count: number
  /** First global breadth-first row, including unscanned sibling payloads. */
  sourceStart: number
  /** Exclusive end in the compact buffer of scanned nodes, before filtering. */
  end: number
}

export function octant(parent: Bounds, index: number): Bounds {
  const min: Bounds['min'] = [...parent.min]
  const max: Bounds['max'] = [...parent.max]
  for (let axis = 0; axis < 3; axis++) {
    const middle = (min[axis] + max[axis]) / 2
    if (index & (4 >> axis)) min[axis] = middle
    else max[axis] = middle
  }
  return { min, max }
}

/** Each advertised level is cumulative. Stop before a partial, proxy or over-budget
 * level. Child records in a Potree 2 hierarchy chunk follow the parent masks in BFS order.
 * A sparse local copy can have the expected file length but holes for missing payloads.
 * Probe small prefixes for the chooser, then decode and validate all chosen bytes in the worker.
 */
export async function pointLevels(files: PotreeFiles, root: Root, requested?: number, focus?: FocusBox) {
  if (requested !== undefined && (!Number.isInteger(requested) || requested < 0 || requested > MAX_DEPTH))
    throw Error('Invalid requested Potree depth.')
  const header = new DataView(root.header)
  const { rootCount } = root.description
  const nodes: PointNode[] = [
    {
      min: root.min,
      max: root.max,
      // Some converters emit a nonempty child mask on ordinary type-1
      // payloads. Follow that mask only within this same hierarchy chunk.
      mask: header.getUint8(1),
      start: root.start,
      bytes: root.bytes,
      count: rootCount,
      sourceStart: 0,
      end: rootCount,
    },
  ]
  const stride = root.decodedBytes / rootCount
  const end = Math.min(root.firstChunkSize, MAX_NODES * RECORD_BYTES)
  // Traverse every descriptor in hierarchy order to preserve sibling offsets
  // and fallback IDs. Only intersecting nodes consume the payload budget.
  const seen = nodes.slice()
  let sourceRows = rootCount
  function hasChildren(parents: PointNode[]) {
    let count = 0
    for (const node of parents) for (let mask = node.mask; mask; mask &= mask - 1) count++
    return count > 0 && (seen.length + count) * RECORD_BYTES <= end
  }
  const levels = [
    {
      depth: 0,
      points: rootCount,
      nodes: 1,
      bytes: root.bytes,
      decodedBytes: root.decodedBytes,
      hasChildren: hasChildren(nodes),
    },
  ]
  const limit = focus ? MAX_DEPTH : (requested ?? MAX_DEPTH)
  let records = new ArrayBuffer(0)
  if (limit && levels[0].hasChildren) records = await files.hierarchy.slice(RECORD_BYTES, end).arrayBuffer()
  const view = new DataView(records)
  let cursor = 0,
    parents = nodes.slice()
  levelsLoop: for (let depth = 1; depth <= limit && levels[depth - 1].hasChildren; depth++) {
    const children: PointNode[] = []
    const included: PointNode[] = []
    let { points, bytes } = levels[depth - 1]
    for (const parent of parents)
      for (let index = 0; index < 8; index++) {
        if (!(parent.mask & (1 << index))) continue
        if (cursor + RECORD_BYTES > view.byteLength) break levelsLoop
        const kind = view.getUint8(cursor),
          mask = view.getUint8(cursor + 1)
        const count = view.getUint32(cursor + 2, true)
        const start = Number(view.getBigUint64(cursor + 6, true))
        const length = Number(view.getBigUint64(cursor + 14, true))
        cursor += RECORD_BYTES
        const sourceStart = sourceRows
        sourceRows += count
        if (
          kind > 1 ||
          !count ||
          sourceRows > root.description.points ||
          !Number.isSafeInteger(start + length) ||
          length < 1 ||
          start + length > files.octree.size ||
          (!root.packed && length !== count * stride)
        ) {
          // Proxies and malformed descriptors block this entire BFS level,
          // even on a focused read. A size budget alone can still permit
          // refinement of a smaller square, so keep that case separate.
          levels[depth - 1].hasChildren = false
          break levelsLoop
        }
        const overlaps = (node: PointNode) => node.start < start + length && node.start + node.bytes > start
        if (seen.some(overlaps) || children.some(overlaps)) {
          levels[depth - 1].hasChildren = false
          break levelsLoop
        }
        const child = { ...octant(parent, index), mask, start, bytes: length, count, end: 0, sourceStart }
        children.push(child)
        if (focus && !intersectsColumn(root, child, focus)) continue
        points += count
        bytes += length
        if (
          count > NODE_POINTS ||
          count * stride > NODE_BYTES ||
          length > NODE_BYTES ||
          points > MAX_POINTS ||
          points * stride > MAX_BYTES ||
          bytes > MAX_BYTES ||
          (!root.fields.has('originalpointindex') && sourceRows > 0x100000000)
        )
          break levelsLoop
        child.end = points
        included.push(child)
      }
    if (!included.length) break
    if (requested === undefined || focus) {
      for (const { start, bytes, count } of included) {
        // A lone all-zero raw point at the coordinate offset can be valid.
        if (!root.packed && count === 1) continue
        const length = Math.min(bytes, root.packed ? 64 : 2 * stride)
        const prefix = new Uint8Array(await files.octree.slice(start, start + length).arrayBuffer())
        if (!prefix.some(Boolean)) break levelsLoop
      }
    }
    seen.push(...children)
    nodes.push(...included)
    parents = children
    levels.push({
      depth,
      points,
      nodes: nodes.length,
      bytes,
      decodedBytes: points * stride,
      hasChildren: depth < MAX_DEPTH && hasChildren(children),
    })
  }
  const selected = levels[levels.length - 1]
  if (focus && selected.depth <= (requested ?? 0))
    throw Error('No complete finer Potree level fits this square. Try a smaller square or another return.')
  if (!focus && requested !== undefined && requested !== selected.depth)
    throw Error('That Potree level is incomplete or exceeds the display budget. Select a coarser level.')
  return {
    nodes,
    levels,
    selected,
    records: records.slice(0, (seen.length - 1) * RECORD_BYTES),
    focus: focus && { ...focus, overviewRows: levels[requested ?? 0].points },
  }
}
export type LevelPlan = Awaited<ReturnType<typeof pointLevels>>

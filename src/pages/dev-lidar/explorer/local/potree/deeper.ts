import type { PotreeFiles, Root } from './header'
import { NODE_BYTES, octant, RECORD_BYTES, type PointNode } from './levels'

/** About eight billion returns at the converter's usual node size. */
const MAX_NODES = 262144

export interface DeeperNode extends PointNode {
  /** 0 for the first level below the overview. */
  depth: number
  parent: number
}
interface Visit {
  box: Pick<PointNode, 'min' | 'max'>
  mask: number
  depth: number
  /** Index in the result, or -1 while still inside the overview. */
  at: number
}

/**
 * Every node below the overview's `depth`. A large hierarchy is written in chunks: a proxy record (type 2) gives the
 * place of the chunk that starts with its own record. Rows are numbered as in `pointLevels`: breadth first in the first
 * chunk, proxies included, and then on through the later chunks in the order they were met.
 */
export async function deeperNodes(files: PotreeFiles, root: Root, depth: number): Promise<DeeperNode[]> {
  const nodes: DeeperNode[] = []
  const chunks: { start: number; bytes: number; top: Visit }[] = [
    {
      start: 0,
      bytes: root.firstChunkSize,
      top: { box: root, mask: new DataView(root.header).getUint8(1), depth: 0, at: -1 },
    },
  ]
  let rows = root.description.rootCount,
    visited = 1
  for (const [index, { start, bytes, top }] of chunks.entries()) {
    const view = new DataView(await files.hierarchy.slice(start, start + bytes).arrayBuffer())
    if (index) {
      // A chunk outside the file leaves out its own branch only.
      if (view.byteLength < RECORD_BYTES || view.getUint8(0) > 1) continue
      top.mask = view.getUint8(1)
      Object.assign(nodes[top.at] ?? {}, payload(view, 0))
    }
    const parents = [top]
    let cursor = RECORD_BYTES
    for (const parent of parents)
      for (let child = 0; child < 8; child++) {
        if (!(parent.mask & (1 << child))) continue
        if (cursor + RECORD_BYTES > view.byteLength) return nodes
        const kind = view.getUint8(cursor),
          mask = view.getUint8(cursor + 1),
          count = view.getUint32(cursor + 2, true)
        const { start, bytes } = payload(view, cursor)
        cursor += RECORD_BYTES
        const sourceStart = rows
        rows += count
        // From here on neither the counts nor the numbering can be relied on.
        if (kind > 2 || rows > root.description.points || ++visited > MAX_NODES) return nodes
        const box = octant(parent.box, child)
        const visit: Visit = { box, mask: kind === 2 ? 0 : mask, depth: parent.depth + 1, at: -1 }
        if (visit.depth > depth) {
          visit.at = nodes.length
          nodes.push({
            ...box,
            mask,
            count,
            end: count,
            sourceStart,
            depth: visit.depth - depth - 1,
            parent: parent.at,
            // A proxy's own record follows with its chunk. Until then it has no payload.
            start: kind === 2 ? 0 : start,
            bytes: kind === 2 ? 0 : bytes,
          })
        }
        if (kind === 2) chunks.push({ start, bytes, top: visit })
        else parents.push(visit)
      }
  }
  return nodes
}

const payload = (view: DataView, at: number) => ({
  start: Number(view.getBigUint64(at + 6, true)),
  bytes: Number(view.getBigUint64(at + 14, true)),
})

/** One damaged record must not keep the others from loading, so each is checked when it is wanted. */
export function checkNode(files: PotreeFiles, root: Root, { start, bytes, count, sourceStart }: DeeperNode) {
  const size = (count * root.decodedBytes) / root.description.rootCount
  if (
    !count ||
    bytes < 1 ||
    !Number.isSafeInteger(start + bytes) ||
    start + bytes > files.octree.size ||
    (!root.packed && bytes !== size)
  )
    throw Error('Damaged Potree node. The rest of the plot is not affected.')
  if (size > NODE_BYTES || bytes > NODE_BYTES) throw Error('This Potree node is too large to load here.')
  if (!root.fields.has('originalpointindex') && sourceStart + count > 0x100000000)
    throw Error('This Potree node is past the largest return number that the explorer can keep.')
}

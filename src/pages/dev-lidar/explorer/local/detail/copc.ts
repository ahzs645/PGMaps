/**
 * COPC is a LAZ file in octree order with an index, so a local one opens at any size: the overview is its top levels
 * and every deeper node is one slice of the file. https://copc.io/copc-specification-1.0.pdf
 */
import type { LazPerf } from 'laz-perf'
import { sha256Hex } from '@/lib/sha256'
import type { Cloud } from '../../cloud'
import type { Bounds } from '../../sceneData'
import {
  colourDepth,
  LOCAL_DRAW_LIMIT,
  LOCAL_PLOT,
  pieceOf,
  plotSize,
  recordOffsets,
  selectRecords,
  withheld,
  type Frame,
  type LocalSource,
  type RecordFormat,
} from './records'
import type { Opened } from './serve'
import type { DetailNode } from './source'
import { shuffle } from './tree'

/** 262,144 records: billions of returns at the usual node size. */
const MAX_HIERARCHY = 8 * 1024 * 1024
const ENTRY_BYTES = 32
/** Decompressed. Writers aim at 100,000 returns or fewer in a node. */
const MAX_NODE_BYTES = 256 * 1024 * 1024
/** The info record is always the first, right after the LAS 1.4 header. */
const INFO_AT = 375 + 54

interface Node {
  key: [depth: number, x: number, y: number, z: number]
  start: number
  bytes: number
  count: number
  /** Row number in the file of its first return. */
  first: number
}

const name = (key: number[]) => key.join('-')
const bad = () => Error('Damaged COPC index. Write the file again or open it as an ordinary LAZ.')

/** All pages of the index, top first, and the bytes they were read from. */
async function hierarchy(file: File, start: number, bytes: number) {
  const nodes: Node[] = []
  const pages = [{ start, bytes }]
  const seen = new Set<number>()
  const read: ArrayBuffer[] = []
  let total = 0
  for (const page of pages) {
    total += page.bytes
    if (seen.has(page.start) || page.bytes < 1 || page.bytes % ENTRY_BYTES || page.start + page.bytes > file.size)
      throw bad()
    if (total > MAX_HIERARCHY) throw Error('This COPC index has more than 262,144 parts. Crop the file first.')
    seen.add(page.start)
    const buffer = await file.slice(page.start, page.start + page.bytes).arrayBuffer()
    read.push(buffer)
    const view = new DataView(buffer)
    for (let at = 0; at < page.bytes; at += ENTRY_BYTES) {
      const key = [0, 4, 8, 12].map((k) => view.getInt32(at + k, true)) as Node['key']
      const start = Number(view.getBigUint64(at + 16, true)),
        bytes = view.getInt32(at + 24, true),
        count = view.getInt32(at + 28, true)
      if (count === -1) pages.push({ start, bytes })
      else if (count < 0 || bytes < 0 || key[0] < 0 || key[0] > 30 || start + bytes > file.size) throw bad()
      else nodes.push({ key, start, bytes, count, first: 0 })
    }
  }
  // Rows are numbered as a reader of the whole file meets them.
  let first = 0
  for (const node of nodes.slice().sort((a, b) => a.start - b.start)) {
    node.first = first
    first += node.count
  }
  nodes.sort((a, b) => a.key[0] - b.key[0])
  if (!nodes.length || nodes[0].key[0] !== 0 || new Set(nodes.map(({ key }) => name(key))).size !== nodes.length)
    throw bad()
  return { nodes, read, points: first }
}

/** A node's records, out of their compression. */
async function records(
  file: File,
  { pointLength, format }: RecordFormat,
  node: Node,
  laz: LazPerf,
  signal?: AbortSignal,
) {
  if (node.count * pointLength > MAX_NODE_BYTES) throw Error('This part of the COPC file is too large to load here.')
  const input = new Uint8Array(await file.slice(node.start, node.start + node.bytes).arrayBuffer())
  signal?.throwIfAborted()
  // A copy that was not finished can have the full length and nothing in it.
  if (!input.some(Boolean)) throw Error('This part of the COPC file is empty. Copy the file again.')
  const result = new Uint8Array(node.count * pointLength)
  const from = laz._malloc(input.byteLength),
    to = laz._malloc(pointLength)
  const decoder = new laz.ChunkDecoder()
  try {
    laz.HEAPU8.set(input, from)
    decoder.open(format, pointLength, from)
    for (let at = 0; at < result.length; at += pointLength) {
      decoder.getPoint(to)
      // The heap can be replaced while it grows, so it is looked up each time.
      result.set(laz.HEAPU8.subarray(to, to + pointLength), at)
    }
  } finally {
    decoder.delete()
    laz._free(from)
    laz._free(to)
  }
  return result
}

const rowsTo = (count: number) => Uint32Array.from({ length: count }, (_, row) => row)

export async function openCopc(
  file: File,
  header: Uint8Array<ArrayBuffer>,
  record: RecordFormat,
  { name: label, epsg, normalized, segment, extra }: LocalSource,
  laz: LazPerf,
  limit = LOCAL_DRAW_LIMIT,
): Promise<Opened> {
  const view = new DataView(header.buffer, header.byteOffset, header.byteLength)
  const double = (at: number) => view.getFloat64(at, true)
  if (header.byteLength < INFO_AT + 160) throw bad()
  const centre = [0, 8, 16].map((at) => double(INFO_AT + at)),
    half = double(INFO_AT + 24)
  // The header keeps the largest and the smallest of each axis in turn.
  const min = [187, 203, 219].map(double),
    max = [179, 195, 211].map(double)
  if (![...centre, ...min, ...max].every(Number.isFinite) || !(half > 0) || min.some((v, axis) => v > max[axis]))
    throw bad()
  const long = (at: number) => Number(view.getBigUint64(at, true))
  const { nodes, read, points } = await hierarchy(file, long(INFO_AT + 40), long(INFO_AT + 48))
  if (points !== long(247)) throw Error('The COPC index does not hold every return of this file.')
  if (points > 0x100000000) throw Error('The explorer can number up to 4,294,967,296 returns. Crop the file first.')
  const size = plotSize(max[0] - min[0], max[1] - min[1], min[2], max[2])

  // Whole levels, so the overview is as dense everywhere as the file allows.
  let top = 0,
    drawn = 0
  for (let depth = 0; top < nodes.length; depth++) {
    const level = nodes.slice(top).findIndex(({ key }) => key[0] !== depth)
    const end = level < 0 ? nodes.length : top + level
    const more = nodes.slice(top, end).reduce((sum, { count }) => sum + count, 0)
    if (depth && drawn + more > limit) break
    if (end === top) break
    drawn += more
    top = end
  }
  const [root] = nodes
  /** A root above the limit is drawn in part. The shuffle is repeatable, so the other part is the node of the rest. */
  const split = root.count > limit
  const rootRows = () => shuffle(rowsTo(root.count))

  const parts: { node: Node; bytes: Uint8Array<ArrayBuffer>; rows: Uint32Array }[] = []
  let mask = 0,
    dropped = 0
  // The header's heights count withheld returns, often birds and echoes far from the ground.
  let low = Infinity,
    high = -Infinity
  const { rgb } = recordOffsets(record.format)
  for (const node of nodes.slice(0, top)) {
    if (!node.count) continue
    const bytes = await records(file, record, node, laz)
    const rows = split && node === root ? rootRows().subarray(0, limit) : rowsTo(node.count)
    const data = new DataView(bytes.buffer)
    for (const row of rows) {
      const at = row * record.pointLength
      if (withheld(data, at, record.format)) {
        dropped++
        continue
      }
      const z = data.getInt32(at + 8, true) * record.scale[2] + record.offset[2]
      low = Math.min(low, z)
      high = Math.max(high, z)
      if (rgb) for (let k = 0; k < 3; k++) mask |= data.getUint16(at + rgb + 2 * k, true)
    }
    parts.push({ node, bytes, rows })
  }
  if (low > high) throw Error('All points at the top of this COPC file are withheld.')
  const originZ = normalized ? 0 : low
  const zero = [min[0], min[1], originZ]
  const colour = rgb ? colourDepth(mask) : undefined
  const frame: Frame = { origin: [min[0], min[1]], originZ, normalized, rgbDivisor: colour?.divisor ?? 1 }
  // One run of records, so that the overview is made like any other selection.
  const total = parts.reduce((sum, { rows }) => sum + rows.length, 0)
  const joined = new Uint8Array(total * record.pointLength)
  const ids = new Uint32Array(total)
  let n = 0
  for (const { node, bytes, rows } of parts)
    for (const row of rows) {
      const at = row * record.pointLength
      joined.set(bytes.subarray(at, at + record.pointLength), n * record.pointLength)
      ids[n++] = node.first + row
    }
  const { instance, ...columns } = selectRecords(
    record,
    new DataView(joined.buffer),
    rowsTo(total),
    frame,
    0,
    (row) => ids[row],
  )

  // The whole file is never read, so its identity is that of its header and its index.
  const digests = await Promise.all([header.slice().buffer, ...read].map((buffer) => sha256Hex(buffer)))
  const cloud: Cloud = {
    id: LOCAL_PLOT,
    label,
    origin: frame.origin,
    size,
    crs: epsg,
    source: await sha256Hex(new TextEncoder().encode(digests.join(':')).buffer),
    sourceCount: points,
    heightRange: [low - originZ, high - originZ],
    ...columns,
    models: [{ id: 'source', label: segment?.name ?? 'Source', instance }],
    local: {
      copc: true,
      normalized,
      originZ,
      format: record.format,
      withheld: dropped,
      segments: !!segment,
      rgbBits: colour?.bits,
      derivedName: extra?.name,
    },
  }

  const below = [...(split ? [root] : []), ...nodes.slice(top)]
  if (!below.some(({ count }) => count)) return { cloud }
  const index = new Map<string, number>()
  const outline = below.map((node, i): DetailNode => {
    const [depth, ...corner] = node.key
    const cell: number[] = corner
    const side = (2 * half) / 2 ** depth
    let parent = -1
    for (let up = depth - 1, at = cell; up >= 0 && parent < 0; up--) {
      at = at.map((v) => v >> 1)
      parent = index.get(name([up, ...at])) ?? -1
    }
    index.set(name(node.key), i)
    // The cube reaches far above and below a flat survey, so it ends where the file's own bounds do.
    const from = cell.map((v, axis) => Math.max(centre[axis] - half + v * side, min[axis]) - zero[axis])
    const to = cell.map((v, axis) => Math.min(centre[axis] - half + (v + 1) * side, max[axis]) - zero[axis])
    return {
      box: [...from, ...to] as Bounds,
      count: split && node === root ? root.count - limit : node.count,
      depth: 0,
      parent,
    }
  })
  for (const node of outline) if (node.parent >= 0) node.depth = outline[node.parent].depth + 1
  return {
    cloud,
    detail: {
      nodes: outline,
      count: outline.reduce((sum, { count }) => sum + count, 0),
      async read(i, signal) {
        const node = below[i]
        if (!node.count) throw Error('This part of the COPC file holds no returns of its own.')
        const bytes = await records(file, record, node, laz, signal)
        const rows = split && node === root ? rootRows().subarray(limit) : rowsTo(node.count)
        return pieceOf(
          cloud,
          selectRecords(record, new DataView(bytes.buffer), rows, frame, 0, (row) => node.first + row),
        )
      },
    },
  }
}

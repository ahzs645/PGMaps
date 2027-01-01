/**
 * The selection loop `largeLaz.worker.ts` runs: decode a batch of chunks and keep the records a selection asks
 * for. No DOM access; chunks arrive through `read`, so the unit tests run it on laz-perf's Node build.
 */
import type { LazPerf } from 'laz-perf'
import type { LazChunk } from './lazChunkTable'
import { pointCell, emptyCells, type PointCells } from './pointCells'
import type { Selection } from './largeLaz'
import { cropRegionTest } from './cropRegion'

export interface DecodeBatch {
  compressed: boolean
  format: number
  length: number
  scale: [number, number, number]
  offset: [number, number, number]
  chunks: LazChunk[]
  selection: Selection | PointCells
}

/** WASM buffers reused across batches: one chunk's compressed bytes and one decoded point. */
export interface DecodeScratch {
  input: number
  inputSize: number
  output: number
}
export const newScratch = (): DecodeScratch => ({ input: 0, inputSize: 0, output: 0 })

/** Subtracting a large LAS offset can move an exact edge off the integer grid. Snap only within rounding error. */
function gridEdge(edge: number, offset: number, scale: number) {
  const position = (edge - offset) / scale
  const nearest = Math.round(position)
  const distance = nearest * scale
  const rounding = 2 * Number.EPSILON * Math.max(Math.abs(edge), Math.abs(offset), Math.abs(distance))
  return Math.abs(distance + offset - edge) <= rounding ? nearest : position
}

export async function decodeBatch(
  module: LazPerf | null,
  batch: DecodeBatch,
  read: (chunk: LazChunk) => Promise<Uint8Array>,
  scratch: DecodeScratch = newScratch(),
) {
  const { selection, scale, offset, length } = batch
  const expected = batch.chunks.reduce((n, c) => n + c.points, 0)
  const room = selection.kind === 'overview' ? Math.ceil(expected / selection.stride) + batch.chunks.length : expected
  const grid = selection.kind === 'coverage' ? selection : null
  const cells = grid && emptyCells(grid)
  const mark = (x: number, y: number) => {
    const i = pointCell(grid!, x * scale[0] + offset[0], y * scale[1] + offset[1])
    if (i >= 0) cells![i >> 3] |= 1 << (i & 7)
  }
  let records = cells ?? new Uint8Array(Math.max(1, Math.min(room, 4_000_000)) * length)
  let count = 0
  const keep = (bytes: Uint8Array, at: number) => {
    if ((count + 1) * length > records.byteLength) {
      const grown = new Uint8Array(records.byteLength * 2)
      grown.set(records)
      records = grown
    }
    records.set(bytes.subarray(at, at + length), count * length)
    count++
  }
  const box = selection.kind === 'area' ? selection.box : null
  // The box in the file's integer units, edges included, so the per-point test needs no floating-point maths.
  const ib = box && [
    Math.ceil(gridEdge(box[0], offset[0], scale[0])),
    Math.ceil(gridEdge(box[1], offset[1], scale[1])),
    Math.floor(gridEdge(box[2], offset[0], scale[0])),
    Math.floor(gridEdge(box[3], offset[1], scale[1])),
  ]
  const stride = selection.kind === 'overview' ? selection.stride : 1
  // A crop region is tested on the real coordinates, only for points already inside the box.
  const region =
    selection.kind === 'area' && selection.region ? cropRegionTest(selection.region, selection.reachM ?? 0) : null
  const inRegion = (x: number, y: number) => !region || region(x * scale[0] + offset[0], y * scale[1] + offset[1])
  for (const chunk of batch.chunks) {
    const bytes = await read(chunk)
    if (bytes.byteLength !== chunk.bytes) throw Error('The file ended early. It may be truncated; download it again.')
    if (!batch.compressed || !module) {
      if (batch.compressed) throw Error('A LAZ decoder is needed for this file.')
      const view = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength)
      for (let i = 0, p = 0; i < chunk.points; i++, p += length) {
        if (cells) {
          mark(view.getInt32(p, true), view.getInt32(p + 4, true))
          continue
        }
        if (ib) {
          const x = view.getInt32(p, true),
            y = view.getInt32(p + 4, true)
          if (x < ib[0] || x > ib[2] || y < ib[1] || y > ib[3] || !inRegion(x, y)) continue
        } else if ((chunk.firstPoint + i) % stride) continue
        keep(bytes, p)
      }
      continue
    }
    if (bytes.byteLength > scratch.inputSize) {
      if (scratch.input) module._free(scratch.input)
      scratch.inputSize = Math.max(bytes.byteLength, scratch.inputSize * 2, 1 << 20)
      scratch.input = module._malloc(scratch.inputSize)
      if (!scratch.input) throw Error('Not enough browser memory to decode this file.')
    }
    // 64 bytes covers every LAS point format's record; the decoder writes one record here per point.
    if (!scratch.output) scratch.output = module._malloc(Math.max(64, length))
    const output = scratch.output
    module.HEAPU8.set(bytes, scratch.input)
    const decoder = new module.ChunkDecoder()
    try {
      decoder.open(batch.format, length, scratch.input)
      let heap = module.HEAPU8,
        ints = new Int32Array(heap.buffer)
      const slot = output >> 2
      for (let i = 0; i < chunk.points; i++) {
        decoder.getPoint(output)
        // Emscripten can grow the heap; never keep a view of the old buffer.
        if (heap.buffer !== module.HEAPU8.buffer) {
          heap = module.HEAPU8
          ints = new Int32Array(heap.buffer)
        }
        if (cells) {
          mark(ints[slot], ints[slot + 1])
          continue
        }
        if (ib) {
          const x = ints[slot],
            y = ints[slot + 1]
          if (x < ib[0] || x > ib[2] || y < ib[1] || y > ib[3] || !inRegion(x, y)) continue
        } else if ((chunk.firstPoint + i) % stride) continue
        keep(heap, output)
      }
    } finally {
      decoder.delete()
    }
  }
  if (cells) return { records: cells, count: expected, read: expected }
  return { records: records.slice(0, count * length), count, read: expected }
}

import unbzip2Stream from '@openpgp/unbzip2-stream'
import { parseLevel2 } from './level2'

const MIB = 1024 * 1024
export const MAX_FILE_BYTES = 96 * MIB
const MAX_EXPANDED = 128 * MIB

/** Read in chunks so an oversized gzip is refused before its entire output is buffered. */
async function boundedBytes(
  stream: ReadableStream<Uint8Array>,
  header: Uint8Array = new Uint8Array(),
  progress?: (mib: number) => void,
): Promise<Uint8Array> {
  const reader = stream.getReader()
  let size = header.length
  let nextUpdate = 4 * MIB
  const pieces: Uint8Array[] = [header]
  while (true) {
    const { done, value } = await reader.read()
    if (done) break
    size += value.length
    if (size > MAX_EXPANDED) {
      await reader.cancel()
      throw new Error('Expanded radar file exceeds 128 MiB.')
    }
    pieces.push(value)
    if (progress && size >= nextUpdate) {
      progress(Math.floor(size / MIB))
      nextUpdate += 4 * MIB
    }
  }
  const joined = new Uint8Array(size)
  let offset = 0
  for (const piece of pieces) {
    joined.set(piece, offset)
    offset += piece.length
  }
  return joined
}

/** Newer AR2V volumes contain length-prefixed, independently compressed bzip2 records. */
function compressedBlocks(bytes: Uint8Array) {
  const view = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength)
  const blocks: Uint8Array[] = []
  let pos = 24
  while (pos + 4 <= bytes.length) {
    const size = Math.abs(view.getInt32(pos))
    pos += 4
    if (!size || pos + size > bytes.length || blocks.length > 1000) throw new Error('Invalid NEXRAD block size.')
    blocks.push(bytes.subarray(pos, pos + size))
    pos += size
  }
  if (pos !== bytes.length) throw new Error('Incomplete NEXRAD file.')
  return new ReadableStream<Uint8Array>({
    start(controller) {
      for (const block of blocks) controller.enqueue(block)
      controller.close()
    },
  })
}

export async function decodeLevel2(blob: Blob, progress?: (mib: number) => void) {
  if (blob.size > MAX_FILE_BYTES) throw new Error('Choose a radar file under 96 MiB.')
  const header = new Uint8Array(await blob.slice(0, 2).arrayBuffer())
  const bytes =
    header[0] === 0x1f && header[1] === 0x8b
      ? await boundedBytes(blob.stream().pipeThrough(new DecompressionStream('gzip')))
      : new Uint8Array(await blob.arrayBuffer())
  if (bytes[28] !== 0x42 || bytes[29] !== 0x5a || bytes[30] !== 0x68) return parseLevel2(bytes)

  // The JavaScript bzip2 step can take seconds on large scans. Report
  // actual decompressed bytes since AR2V carries no expanded size.
  const raw = await boundedBytes(unbzip2Stream(compressedBlocks(bytes), MAX_EXPANDED), bytes.subarray(0, 24), progress)
  return parseLevel2(raw)
}

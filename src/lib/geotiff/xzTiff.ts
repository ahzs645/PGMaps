/**
 * LZMA-compressed TIFF blocks (34925) as libtiff writes them: one xz stream per block, its filter
 * chain a delta filter (distance 1 by default) ahead of LZMA2, and no check. xz-decompress decodes
 * LZMA2 but has no delta filter, so the block header is rewritten to list LZMA2 alone (the same
 * size, so the stream's index still holds) and the delta is undone here afterwards. Exact: the
 * delta filter only adds each byte to the one `distance` before it.
 *
 * No DOM and no network: the stream and its decoder are passed in.
 */

const MAGIC = [0xfd, 0x37, 0x7a, 0x58, 0x5a, 0x00]
const DELTA = 0x03
const LZMA2 = 0x21

let crcTable: Uint32Array | null = null
export function crc32(bytes: Uint8Array): number {
  if (!crcTable) {
    crcTable = new Uint32Array(256)
    for (let n = 0; n < 256; n++) {
      let c = n
      for (let k = 0; k < 8; k++) c = c & 1 ? 0xedb88320 ^ (c >>> 1) : c >>> 1
      crcTable[n] = c >>> 0
    }
  }
  let crc = 0xffffffff
  for (let i = 0; i < bytes.length; i++) crc = crcTable[(crc ^ bytes[i]) & 0xff] ^ (crc >>> 8)
  return (crc ^ 0xffffffff) >>> 0
}

function varint(bytes: Uint8Array, at: number): [value: number, next: number] {
  let value = 0
  let scale = 1
  for (let i = 0; i < 9; i++) {
    const b = bytes[at + i]
    value += (b & 0x7f) * scale
    if (!(b & 0x80)) return [value, at + i + 1]
    scale *= 128
  }
  throw Error('The LZMA block header is not readable.')
}

/**
 * The xz stream with its first block's delta filter taken out, and the delta distance to undo
 * (0 where the stream had none and is returned as it was).
 */
export function withoutDeltaFilter(stream: Uint8Array): { stream: Uint8Array; distance: number } {
  if (stream.length < 24 || MAGIC.some((b, i) => stream[i] !== b)) throw Error('This LZMA block is not an xz stream.')
  const at = 12
  const headerSize = (stream[at] + 1) * 4
  const header = stream.subarray(at, at + headerSize)
  if (
    crc32(header.subarray(0, headerSize - 4)) !==
    new DataView(header.buffer, header.byteOffset).getUint32(headerSize - 4, true)
  )
    throw Error('The LZMA block header does not match its checksum.')
  const flags = header[1]
  let p = 2
  const sizes: number[] = []
  for (const bit of [0x40, 0x80])
    if (flags & bit) {
      const start = p
      ;[, p] = varint(header, p)
      sizes.push(...header.subarray(start, p))
    }
  const filters: { id: number; props: Uint8Array }[] = []
  for (let f = 0; f <= (flags & 0x03); f++) {
    const [id, a] = varint(header, p)
    const [length, b] = varint(header, a)
    filters.push({ id, props: header.subarray(b, b + length) })
    p = b + length
  }
  const delta = filters.find((f) => f.id === DELTA)
  if (!delta) return { stream, distance: 0 }
  const kept = filters.filter((f) => f !== delta)
  if (kept.length !== 1 || kept[0].id !== LZMA2) throw Error('This LZMA block uses filters PGMaps cannot read.')
  // Check type None: a check over the bytes before the delta is undone would not match.
  if ((stream[7] & 0x0f) !== 0)
    throw Error('This LZMA block carries a check PGMaps cannot verify after its delta filter.')

  const rebuilt = new Uint8Array(headerSize)
  rebuilt[0] = stream[at]
  rebuilt[1] = (flags & 0xc0) | (kept.length - 1)
  let q = 2
  rebuilt.set(sizes, q)
  q += sizes.length
  rebuilt[q++] = LZMA2
  rebuilt[q++] = kept[0].props.length
  rebuilt.set(kept[0].props, q)
  new DataView(rebuilt.buffer).setUint32(headerSize - 4, crc32(rebuilt.subarray(0, headerSize - 4)), true)
  const out = stream.slice()
  out.set(rebuilt, at)
  return { stream: out, distance: delta.props[0] + 1 }
}

/** Undo the xz delta filter in place: each byte is added to the one `distance` before it. */
export function undoDelta(bytes: Uint8Array, distance: number) {
  for (let i = distance; i < bytes.length; i++) bytes[i] = (bytes[i] + bytes[i - distance]) & 0xff
}

/** Decode one libtiff LZMA block, given a decoder for plain xz streams of LZMA2. */
export async function decodeTiffLzma(
  block: Uint8Array,
  decodeXz: (stream: Uint8Array) => Promise<Uint8Array>,
): Promise<Uint8Array> {
  const { stream, distance } = withoutDeltaFilter(block)
  const out = await decodeXz(stream)
  if (distance) undoDelta(out, distance)
  return out
}

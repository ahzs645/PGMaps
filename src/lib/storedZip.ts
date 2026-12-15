import { strFromU8, strToU8 } from 'fflate'

export type ByteRange = { start: number; end: number }
type StoredEntry = ByteRange & { checksum: number }

const checksumTable = Uint32Array.from({ length: 256 }, (_, n) => {
  for (let i = 0; i < 8; i++) n = n & 1 ? (n >>> 1) ^ 0xedb88320 : n >>> 1
  return n
})
export function crc(bytes: Uint8Array, previous = 0) {
  let value = previous ^ 0xffffffff
  for (let i = 0; i < bytes.length; i++) value = (value >>> 8) ^ checksumTable[(value ^ bytes[i]) & 255]
  return (value ^ 0xffffffff) >>> 0
}

const view = (bytes: Uint8Array) => new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength)

/** Classic ZIP with stored entries only. Both PGMaps formats check complete, adjacent ranges,
 * matching headers and unique names before using any member. Callers whitelist names and
 * check CRCs as they consume file slices. No paths from an archive ever reach the filesystem. */
export function* storedDirectory(
  size: number,
  limit: number,
  assert: (ok: unknown) => void,
): Generator<ByteRange, Map<string, StoredEntry>, Uint8Array> {
  const end = size - 22
  assert(end > 0)
  const v = view(yield { start: end, end: size })
  assert(v.byteLength === 22 && v.getUint32(0, true) === 0x06054b50 && !v.getUint32(4, true) && !v.getUint16(20, true))
  const count = v.getUint16(10, true),
    dir = v.getUint32(16, true)
  assert(
    count >= 2 &&
      count <= limit &&
      count === v.getUint16(8, true) &&
      dir + v.getUint32(12, true) === end &&
      end - dir <= 106 * count,
  )
  const index = yield { start: dir, end }
  assert(index.length === end - dir)
  const table = view(index)
  const files = new Map<string, StoredEntry>()
  let pos = 0,
    entry = 0
  for (let i = 0; i < count; i++) {
    assert(
      entry + 46 <= index.length &&
        table.getUint32(entry, true) === 0x02014b50 &&
        table.getUint32(entry + 42, true) === pos &&
        table.getUint32(entry + 8, true) === 0 &&
        !table.getUint32(entry + 30, true) &&
        !table.getUint16(entry + 34, true),
    )
    const length = table.getUint32(entry + 20, true),
      n = table.getUint16(entry + 28, true)
    const start = pos + 30 + n
    assert(
      n > 0 &&
        n <= 60 &&
        entry + 46 + n <= index.length &&
        start + length <= dir &&
        length > 0 &&
        table.getUint32(entry + 24, true) === length,
    )
    const name = strFromU8(index.subarray(entry + 46, entry + 46 + n))
    assert(!files.has(name))
    const header = yield { start: pos, end: start }
    assert(
      header.length === 30 + n &&
        view(header).getUint32(0, true) === 0x04034b50 &&
        header.subarray(6, 30).every((b, j) => b === index[entry + 8 + j]) &&
        name === strFromU8(header.subarray(30)),
    )
    files.set(name, { start, end: start + length, checksum: table.getUint32(entry + 16, true) })
    pos = start + length
    entry += 46 + n
  }
  assert(entry === index.length && pos === dir)
  return files
}

/** Classic ZIP, stored entries with fixed ASCII names. Keep the data in its original
 * buffers so a large project needs no second contiguous copy on the phone. */
export function storedZipParts(files: Record<string, Uint8Array>, limit: number, tooLarge: string) {
  const parts: Uint8Array[] = [],
    directory: Uint8Array[] = []
  let offset = 0
  for (const [key, data] of Object.entries(files)) {
    const name = strToU8(key)
    const header = new Uint8Array(30 + name.length)
    const v = view(header)
    v.setUint32(0, 0x04034b50, true)
    v.setUint16(4, 20, true)
    v.setUint16(12, 33, true) // 1980-01-01. No timestamp or author metadata.
    v.setUint32(14, crc(data), true)
    v.setUint32(18, data.length, true)
    v.setUint32(22, data.length, true)
    v.setUint16(26, name.length, true)
    header.set(name, 30)
    const index = new Uint8Array(46 + name.length)
    const entry = view(index)
    entry.setUint32(0, 0x02014b50, true)
    entry.setUint16(4, 20, true)
    index.set(header.subarray(4, 30), 6)
    entry.setUint32(42, offset, true)
    index.set(name, 46)
    parts.push(header, data)
    directory.push(index)
    offset += header.length + data.length
  }
  const end = new Uint8Array(22)
  const v = view(end)
  v.setUint32(0, 0x06054b50, true)
  v.setUint16(8, directory.length, true)
  v.setUint16(10, directory.length, true)
  const length = directory.reduce((n, b) => n + b.length, 0)
  v.setUint32(12, length, true)
  v.setUint32(16, offset, true)
  if (offset + length + end.length > limit) throw Error(tooLarge)
  return [...parts, ...directory, end]
}

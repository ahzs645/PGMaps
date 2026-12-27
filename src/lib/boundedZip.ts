export const LOCAL_BUNDLE_LIMITS = {
  compressed: 128 * 1024 * 1024,
  unpacked: 256 * 1024 * 1024,
  file: 128 * 1024 * 1024,
  files: 10000,
  records: 4000,
  manifest: 2 * 1024 * 1024,
}
/** Rejects oversized entries before JSZip inflates them. ZIP64 and split archives are outside this bounded format. */
export function inspectLocalZip(
  bytes: Uint8Array,
  limits: { maxEntries?: number; maxFileBytes?: number; maxTotalBytes?: number; maxCompressedBytes?: number } = {},
) {
  const maximum = {
    maxEntries: LOCAL_BUNDLE_LIMITS.files,
    maxFileBytes: LOCAL_BUNDLE_LIMITS.file,
    maxTotalBytes: LOCAL_BUNDLE_LIMITS.unpacked,
    maxCompressedBytes: LOCAL_BUNDLE_LIMITS.compressed,
    ...limits,
  }
  if (bytes.byteLength > maximum.maxCompressedBytes) throw new Error('The ZIP exceeds the compressed size limit.')
  const view = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength)
  let end = -1
  for (let offset = bytes.byteLength - 22; offset >= Math.max(0, bytes.byteLength - 65557); offset--) {
    if (
      view.getUint32(offset, true) === 0x06054b50 &&
      offset + 22 + view.getUint16(offset + 20, true) === bytes.byteLength
    ) {
      end = offset
      break
    }
  }
  if (end < 0) throw new Error('This file is not a supported ZIP archive.')
  const count = view.getUint16(end + 10, true)
  const size = view.getUint32(end + 12, true)
  let cursor = view.getUint32(end + 16, true)
  if (
    view.getUint16(end + 4, true) ||
    view.getUint16(end + 6, true) ||
    view.getUint16(end + 8, true) !== count ||
    count > maximum.maxEntries ||
    cursor + size !== end
  )
    throw new Error('Split, ZIP64 or oversized archives are not supported.')
  let total = 0
  const names = new Set<string>()
  const entries: { name: string; compressedBytes: number; uncompressedBytes: number; crc32: number }[] = []
  for (let index = 0; index < count; index++) {
    if (cursor + 46 > end || view.getUint32(cursor, true) !== 0x02014b50) throw new Error('Invalid ZIP directory.')
    const length = view.getUint16(cursor + 28, true)
    const extra = view.getUint16(cursor + 30, true)
    const comment = view.getUint16(cursor + 32, true)
    const unpacked = view.getUint32(cursor + 24, true)
    const compressed = view.getUint32(cursor + 20, true)
    if (
      cursor + 46 + length + extra + comment > end ||
      view.getUint16(cursor + 8, true) & 1 ||
      unpacked > maximum.maxFileBytes ||
      compressed > maximum.maxCompressedBytes
    )
      throw new Error('Encrypted or oversized archive entries are not supported.')
    const name = new TextDecoder('utf-8', { fatal: true }).decode(bytes.subarray(cursor + 46, cursor + 46 + length))
    const path = name.endsWith('/') ? name.slice(0, -1) : name
    if (
      !path ||
      path.length > 1000 ||
      /^[a-z]:|^[/\\]/i.test(path) ||
      path.includes('\\') ||
      [...path].some((character) => character.charCodeAt(0) < 32) ||
      path.split('/').some((part) => !part || part === '.' || part === '..')
    )
      throw new Error('The ZIP contains an unsafe path.')
    if (names.has(name)) throw new Error('Duplicate archive paths are not supported.')
    names.add(name)
    total += unpacked
    if (total > maximum.maxTotalBytes) throw new Error('The archive exceeds its unpacked size limit.')
    if (name === 'manifest.json' && unpacked > LOCAL_BUNDLE_LIMITS.manifest)
      throw new Error('The archive manifest is too large.')
    entries.push({
      name,
      compressedBytes: compressed,
      uncompressedBytes: unpacked,
      crc32: view.getUint32(cursor + 16, true),
    })
    cursor += 46 + length + extra + comment
  }
  if (cursor !== end) throw new Error('Invalid ZIP directory length.')
  return { entries, uncompressedBytes: total }
}

const crcTable = Uint32Array.from({ length: 256 }, (_, value) => {
  for (let bit = 0; bit < 8; bit++) value = value & 1 ? 0xedb88320 ^ (value >>> 1) : value >>> 1
  return value >>> 0
})
type ZipStreamFile = import('jszip').JSZipObject & {
  internalStream(type: 'uint8array'): import('jszip').JSZipStreamHelper<Uint8Array>
}

/** Bounded expansion, including forged size declarations. CRC is checked while streaming each entry. */
export async function readBoundedLocalZip(
  bytes: Uint8Array,
  limits: Parameters<typeof inspectLocalZip>[1] = {},
  onProgress?: (message: string) => void,
): Promise<Map<string, Uint8Array>> {
  const inspection = inspectLocalZip(bytes, limits)
  const { default: JSZip } = await import('jszip')
  // Automatic CRC checking expands everything before a caller can bound actual output. Do it during the stream.
  const zip = await JSZip.loadAsync(bytes, { checkCRC32: false, createFolders: false })
  const files = new Map<string, Uint8Array>()
  for (let index = 0; index < inspection.entries.length; index++) {
    const entry = inspection.entries[index]
    if (entry.name.endsWith('/')) {
      if (entry.uncompressedBytes !== 0 || entry.crc32 !== 0)
        throw new Error('Archive directories cannot contain file data.')
      continue
    }
    const item = zip.file(entry.name) as ZipStreamFile | null
    if (!item || (item.unsafeOriginalName && item.unsafeOriginalName !== entry.name))
      throw new Error('The archive contains an unsafe or inconsistent file path.')
    onProgress?.(`Reading archive file ${index + 1} of ${inspection.entries.length}`)
    const content = await new Promise<Uint8Array>((resolve, reject) => {
      const stream = item.internalStream('uint8array')
      let chunks: Uint8Array[] = []
      let size = 0
      let crc = 0xffffffff
      let settled = false
      const fail = (reason: unknown) => {
        if (settled) return
        settled = true
        chunks = []
        stream.pause()
        reject(reason)
      }
      stream.on('data', (chunk) => {
        if (settled) return
        size += chunk.byteLength
        if (size > entry.uncompressedBytes) {
          fail(new Error(`Archive file exceeds its declared expansion bound: ${entry.name}.`))
          return
        }
        for (const value of chunk) crc = crcTable[(crc ^ value) & 0xff] ^ (crc >>> 8)
        chunks.push(chunk)
      })
      stream.on('error', fail)
      stream.on('end', () => {
        if (settled) return
        if (size !== entry.uncompressedBytes || (crc ^ 0xffffffff) >>> 0 !== entry.crc32) {
          fail(new Error(`CRC32 or size verification failed: ${entry.name}.`))
          return
        }
        settled = true
        const output = new Uint8Array(size)
        let offset = 0
        for (const chunk of chunks) {
          output.set(chunk, offset)
          offset += chunk.byteLength
        }
        chunks = []
        resolve(output)
      })
      stream.resume()
    })
    files.set(entry.name, content)
  }
  return files
}

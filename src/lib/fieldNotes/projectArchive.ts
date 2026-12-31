import { storedDirectory, storedZipParts, type ByteRange } from '../storedZip'
import { maxFile } from './notebook'
import { crc32 } from '@/lib/bytes'

export const bundleLimit = 256 * 1024 * 1024
export const maxMaps = 16
export type { ByteRange } from '../storedZip'
function assert(condition: unknown): asserts condition {
  if (!condition) throw Error('Incomplete or unsupported project archive. Re-export it from PGMaps.')
}
export function storedParts(files: Record<string, Uint8Array>) {
  return storedZipParts(files, bundleLimit, 'This project exceeds 256 MiB. Remove maps or photos.')
}

type Entries = Map<string, Uint8Array>
/** The caller supplies bounded slices of the selected file. No extraction to disk,
 * decompression or path derived from the manifest. Check the directory before reading bodies. */
export function* members(size: number): Generator<ByteRange, Entries | Uint8Array, Uint8Array> {
  if (size > bundleLimit) throw Error('Choose a project up to 256 MiB.')
  assert(Number.isSafeInteger(size) && size >= 2)
  const magic = yield { start: 0, end: 2 }
  if (magic[0] !== 80 || magic[1] !== 75) {
    if (size > maxFile) throw Error('JSON projects must fit in 32 MiB.')
    const json = yield { start: 0, end: size }
    assert(json.length === size)
    return json
  }
  const directory = yield* storedDirectory(size, 2 + maxMaps * 6, assert)
  const files: Entries = new Map()
  for (const [name, { start, end, checksum }] of directory) {
    const length = end - start
    assert(
      length <= 40000000 &&
        /^(?:maps\.json|project\.json|\d{1,2}(?:\.(?:jpg|pdf|pmtiles|f32)|-q[0-3]\.jpg|-\d+-\d+\.pbf))$/.test(name),
    )
    if (name === 'maps.json') assert(length <= 64000)
    if (name === 'project.json') assert(length <= maxFile)
    const data = yield { start, end }
    assert(data.length === length && crc32(data) === checksum)
    files.set(name, data)
  }
  return files
}

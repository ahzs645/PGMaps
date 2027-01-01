import { sha256Hex } from '@/lib/sha256'
import { ARCHIVE_HASH, REVIEW_HASHES } from './reviewHashes'

/** The private file can be opened locally without shipping it as a public JS asset.
 * A 512-byte directory is followed by the overview, the ground raster and 25 independently
 * compressed point sets, optionally followed by two Revelstoke root nodes, so selecting a tile never expands the full survey in memory. */
const HEADER = 512
const MAGIC = 'PGMAPS-NAZKO-1'
const WITH_PAIR = 'PGMAPS-LIDAR-1'
export type LocalSurvey = {
  overview: string
  terrain?: string
  tiles?: readonly Blob[]
  pair?: Record<'3792' | '3793', string>
}

export async function surveyDirectory(file: Blob) {
  const header = await file.slice(0, HEADER).text()
  const [magic, sizes, extra] = header.trimEnd().split('\n')
  if (
    extra !== undefined ||
    (magic !== MAGIC && magic !== WITH_PAIR) ||
    !sizes ||
    sizes.length > HEADER - 18 ||
    !/^\d+(,\d+)+$/.test(sizes)
  )
    throw Error('Choose the PGMaps survey file (.pgmaps).')
  const lengths = sizes.split(',').map(Number)
  if (
    lengths.length !== (magic === MAGIC ? 27 : 29) ||
    lengths.some((n) => !Number.isSafeInteger(n) || n < 100 || n > 12 * 1024 * 1024)
  )
    throw Error('Invalid survey directory.')
  let offset = HEADER
  const parts = lengths.map((n) => {
    const part = file.slice(offset, offset + n, 'application/gzip')
    offset += n
    return part
  })
  if (offset !== file.size) throw Error('The survey file is incomplete or contains extra bytes.')
  return parts
}

/** Check uncompressed bytes, since zlib versions need not produce identical deflate blocks. */
export async function verifiedBytes(part: Blob, index: number, signal?: AbortSignal): Promise<ArrayBuffer> {
  signal?.throwIfAborted()
  if (!REVIEW_HASHES[index]) throw Error('Unrecognized survey member.')
  if (!globalThis.crypto?.subtle) throw Error('Open the explorer locally or over HTTPS to verify the survey.')
  const reader = part.stream().pipeThrough(new DecompressionStream('gzip'), { signal }).getReader()
  const chunks: Uint8Array<ArrayBuffer>[] = []
  let length = 0
  for (;;) {
    const { done, value } = await reader.read()
    if (done) break
    length += value.length
    if (length > (index === 1 ? 100000 : 40 * 1024 * 1024)) {
      await reader.cancel()
      throw Error('Survey member exceeds its size limit.')
    }
    chunks.push(value)
  }
  const bytes = await new Blob(chunks).arrayBuffer()
  signal?.throwIfAborted()
  const actual = await sha256Hex(bytes)
  signal?.throwIfAborted()
  if (actual !== REVIEW_HASHES[index] && !(index === 0 && actual === ARCHIVE_HASH))
    throw Error('Survey member did not match the reviewed source.')
  return bytes
}

export async function openSurvey(
  file: Blob,
  signal?: AbortSignal,
  onProgress?: (part: number, total: number) => void,
): Promise<LocalSurvey> {
  signal?.throwIfAborted()
  const parts = await surveyDirectory(file)
  const [overview, terrain] = parts
  const tiles = parts.slice(2, 27)
  const members = parts.length === 29 ? [0, 1, 27, 28] : [0, 1]
  for (const [i, index] of members.entries()) {
    signal?.throwIfAborted()
    onProgress?.(i + 1, members.length)
    await verifiedBytes(parts[index], index, signal)
  }
  signal?.throwIfAborted()
  const pair =
    parts.length === 29 ? { '3792': URL.createObjectURL(parts[27]), '3793': URL.createObjectURL(parts[28]) } : undefined
  return { overview: URL.createObjectURL(overview), terrain: URL.createObjectURL(terrain), tiles, pair }
}
export function releaseSurvey(survey?: LocalSurvey) {
  if (!survey?.tiles) return
  URL.revokeObjectURL(survey.overview)
  if (survey.terrain) URL.revokeObjectURL(survey.terrain)
  if (survey.pair) for (const url of Object.values(survey.pair)) URL.revokeObjectURL(url)
}

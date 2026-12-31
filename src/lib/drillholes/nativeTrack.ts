/** Native depth preview. Only independently qualified tracks with immutable checksums are accepted. */
const SHA = /^[a-f0-9]{64}$/
const BLOCK = 256
const MAX_MANIFEST = 2 * 1024 * 1024
export type NativeTrack = {
  track_id: string
  payload_sha256: string
  positions: number
  bytes: number
  dtype: '<f4'
  raw_order: 'ascending_depth' | 'descending_depth'
  recovery: 'Complete' | 'Complete from fragment' | 'Candidate gamma'
  unit: string | null
  first_m: number
  step_m: number
  depth_reference: string
  block_samples: 256
  block_sha256: string[]
}
export type TrackPoint = {
  index: number
  depth: number
  value: number | null
  flag: 'source_missing' | 'review_99999' | 'nonfinite' | 'recorded'
}
const invalid = (message: string): never => {
  throw new Error(message)
}
const obj = (x: unknown): Record<string, unknown> =>
  x !== null && typeof x === 'object' && !Array.isArray(x)
    ? (x as Record<string, unknown>)
    : invalid('Invalid native track descriptor.')
const integer = (x: unknown): x is number => typeof x === 'number' && Number.isSafeInteger(x)
const finite = (x: unknown): x is number => typeof x === 'number' && Number.isFinite(x)
const short = (x: unknown): x is string => typeof x === 'string' && x.length > 0 && x.length <= 240
const sha = (x: unknown): x is string => typeof x === 'string' && SHA.test(x)
export function parseNativeManifest(value: unknown): NativeTrack[] {
  const doc = obj(value)
  if (
    doc.format !== 'pgmaps-native-depth-v1' ||
    !Array.isArray(doc.tracks) ||
    !doc.tracks.length ||
    doc.tracks.length > 128
  )
    return invalid('Unsupported native track manifest.')
  const ids = new Set<string>()
  const hashes = new Map<string, { bytes: number; blocks: string[] }>()
  let uniqueBytes = 0
  return doc.tracks.map((entry: unknown) => {
    const t = obj(entry)
    if (
      !short(t.track_id) ||
      ids.has(t.track_id) ||
      !sha(t.payload_sha256) ||
      !integer(t.positions) ||
      t.positions < 1 ||
      t.positions > 4_000_000 ||
      t.bytes !== t.positions * 4 ||
      t.dtype !== '<f4' ||
      (t.raw_order !== 'ascending_depth' && t.raw_order !== 'descending_depth') ||
      (t.recovery !== 'Complete' && t.recovery !== 'Complete from fragment' && t.recovery !== 'Candidate gamma') ||
      !(t.unit === null || short(t.unit)) ||
      !finite(t.first_m) ||
      !finite(t.step_m) ||
      t.step_m <= 0 ||
      !Number.isFinite(t.first_m + (t.positions - 1) * t.step_m) ||
      !short(t.depth_reference) ||
      t.block_samples !== BLOCK ||
      !Array.isArray(t.block_sha256) ||
      t.block_sha256.length !== Math.ceil(t.positions / BLOCK) ||
      !t.block_sha256.every(sha)
    )
      return invalid(
        'Invalid or unqualified native track. Verified depth orientation, grid and block checksums are required.',
      )
    ids.add(t.track_id)
    const prior = hashes.get(t.payload_sha256)
    if (prior && (prior.bytes !== t.positions * 4 || prior.blocks.join(',') !== t.block_sha256.join(',')))
      return invalid('Conflicting content-addressed native track metadata.')
    if (!prior) {
      uniqueBytes += t.positions * 4
      if (uniqueBytes > 2_000_000_000) return invalid('Native collection exceeds approved size.')
      hashes.set(t.payload_sha256, { bytes: t.positions * 4, blocks: t.block_sha256 as string[] })
    }
    return {
      track_id: t.track_id,
      payload_sha256: t.payload_sha256,
      positions: t.positions,
      bytes: t.positions * 4,
      dtype: '<f4',
      raw_order: t.raw_order,
      recovery: t.recovery,
      unit: t.unit,
      first_m: t.first_m,
      step_m: t.step_m,
      depth_reference: t.depth_reference,
      block_samples: BLOCK,
      block_sha256: t.block_sha256,
    }
  })
}
export function nativeManifestUrl(input: string): URL {
  const url = new URL(input.trim())
  if (
    !(url.protocol === 'https:' || (url.protocol === 'http:' && ['localhost', '127.0.0.1'].includes(url.hostname))) ||
    url.username ||
    url.password ||
    url.hash ||
    url.search ||
    !url.pathname.endsWith('/native-manifest.json')
  )
    return invalid('Enter a direct HTTPS native-manifest.json URL, without login, redirects or query parameters.')
  return url
}
async function bounded(response: Response, maximum: number): Promise<Uint8Array<ArrayBuffer>> {
  const reader = response.body?.getReader()
  if (!reader) return invalid('Response has no readable body.')
  const buffer = new Uint8Array(maximum)
  let size = 0
  try {
    while (true) {
      const { done, value } = await reader.read()
      if (done) break
      if (size + value.byteLength > maximum) {
        await reader.cancel()
        return invalid('Response exceeded its verified size.')
      }
      buffer.set(value, size)
      size += value.byteLength
    }
  } finally {
    reader.releaseLock()
  }
  return buffer.slice(0, size)
}
export async function openNativeManifest(input: string, signal?: AbortSignal) {
  const url = nativeManifestUrl(input)
  const response = await fetch(url, { credentials: 'omit', redirect: 'error', cache: 'no-cache', signal })
  if (!response.ok || !response.headers.get('content-type')?.includes('json'))
    return invalid('Native track manifest could not be read. Use a direct no-login approved host.')
  const bytes = await bounded(response, MAX_MANIFEST)
  const tracks = parseNativeManifest(JSON.parse(new TextDecoder('utf-8', { fatal: true }).decode(bytes)))
  return { url, tracks }
}

export const NATIVE_BLOCK_SAMPLES = BLOCK
export async function verifyNativeBlocks(
  track: NativeTrack,
  first: number,
  last: number,
  bytes: Uint8Array<ArrayBuffer>,
) {
  if (
    !integer(first) ||
    !integer(last) ||
    first < 0 ||
    last < first ||
    last >= track.block_sha256.length ||
    last - first >= 256
  )
    return invalid('Invalid bounded native block group.')
  const lo = first * BLOCK * 4,
    hi = Math.min(track.bytes, (last + 1) * BLOCK * 4)
  if (bytes.byteLength !== hi - lo) return invalid('The native block group is truncated.')
  for (let block = first; block <= last; block++) {
    const offset = (block - first) * BLOCK * 4
    const part = bytes.slice(offset, Math.min(bytes.byteLength, offset + BLOCK * 4))
    const digest = Array.from(new Uint8Array(await crypto.subtle.digest('SHA-256', part)), (b) =>
      b.toString(16).padStart(2, '0'),
    ).join('')
    if (digest !== track.block_sha256[block]) return invalid('Native block checksum does not match.')
  }
}
export async function fetchNativeBlocks(
  track: NativeTrack,
  manifest: URL,
  first: number,
  last: number,
  signal?: AbortSignal,
  bulk = false,
) {
  if (
    !integer(first) ||
    !integer(last) ||
    first < 0 ||
    last < first ||
    last >= track.block_sha256.length ||
    last - first >= 256
  )
    return invalid('Invalid bounded native block group.')
  const safe = nativeManifestUrl(manifest.href)
  const asset = new URL('payloads/' + track.payload_sha256 + '.f32', safe)
  const lo = first * BLOCK * 4,
    hi = Math.min(track.bytes, (last + 1) * BLOCK * 4) - 1
  const response = await fetch(asset, {
    credentials: 'omit',
    redirect: 'error',
    cache: 'force-cache',
    signal,
    headers: {
      Range: `bytes=${lo}-${hi}`,
      ...(bulk && safe.hostname === 'data.map.ahmad.sh' && safe.pathname.startsWith('/mining/v1/')
        ? { 'X-PGMaps-Download': 'bulk' }
        : {}),
    },
  })
  if (response.status === 429 || response.status === 503)
    return invalid('The data host reached its usage allowance. Try later.')
  if (response.status !== 206 || response.headers.get('Content-Range') !== `bytes ${lo}-${hi}/${track.bytes}`)
    return invalid('The host did not return the requested partial range.')
  const bytes = await bounded(response, hi - lo + 1)
  await verifyNativeBlocks(track, first, last, bytes)
  return bytes
}
export type NativeBlockReader = (
  track: NativeTrack,
  manifest: URL,
  first: number,
  last: number,
  signal?: AbortSignal,
) => Promise<Uint8Array<ArrayBuffer>>

const missing = new Set(
  [-999, -999.25, -1e32].map((v) => {
    const d = new DataView(new ArrayBuffer(4))
    d.setFloat32(0, v, true)
    return d.getUint32(0, true)
  }),
)
export async function readNativeWindow(
  track: NativeTrack,
  manifest: URL,
  start: number,
  stop: number,
  signal?: AbortSignal,
  blockReader: NativeBlockReader = fetchNativeBlocks,
): Promise<TrackPoint[]> {
  if (!integer(start) || !integer(stop) || start < 0 || stop > track.positions || stop <= start || stop - start > 1024)
    return invalid('Choose a depth window with at most 1,024 samples.')
  const reverse = track.raw_order === 'descending_depth'
  const rawStart = reverse ? track.positions - stop : start,
    rawStop = reverse ? track.positions - start : stop
  const points: TrackPoint[] = []
  for (let block = Math.floor(rawStart / BLOCK); block <= Math.floor((rawStop - 1) / BLOCK); block++) {
    const bytes = await blockReader(track, manifest, block, block, signal)
    // The reader may use disk, but no unverified bytes reach the decoder.
    await verifyNativeBlocks(track, block, block, bytes)
    const view = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength)
    for (let raw = Math.max(rawStart, block * BLOCK); raw < Math.min(rawStop, (block + 1) * BLOCK); raw++) {
      const offset = (raw - block * BLOCK) * 4,
        val = view.getFloat32(offset, true),
        bits = view.getUint32(offset, true)
      const index = reverse ? track.positions - 1 - raw : raw
      const flag = missing.has(bits)
        ? 'source_missing'
        : !Number.isFinite(val)
          ? 'nonfinite'
          : val === 99999
            ? 'review_99999'
            : 'recorded'
      points.push({
        index,
        depth: track.first_m + index * track.step_m,
        value: flag === 'source_missing' || flag === 'nonfinite' ? null : val,
        flag,
      })
    }
  }
  if (reverse) points.reverse()
  return points
}

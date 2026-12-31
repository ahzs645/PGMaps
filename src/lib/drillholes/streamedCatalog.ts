/** Opt-in static catalog. The site supplies no drillhole data or catalog URL. */
export type Collar = [number, number, number, number, number | null, number | null, number, number, number]
export type LogRow = [number | null, number | null, number | null, string | null, number]
export type AssayRow = [
  number | null,
  number | null,
  number | null,
  number | null,
  number | null,
  number | null,
  number | null,
  number | null,
  number,
]
export type DrillholeDetail = { c: Collar; a: AssayRow[]; g: LogRow[] }
type FileReceipt = { bytes: number; sha256: string }
export type StreamManifest = {
  format: 'pgmaps-drillhole-stream-v1'
  release_id: string
  marker_count: number
  source_table_ids: { bc_collars: string; bc_assays: string; bc_logs: string }
  markers: FileReceipt
  shards: Record<string, FileReceipt>
}
const SHA = /^[a-f0-9]{64}$/
const MAX_MANIFEST = 128 * 1024
const MAX_MARKERS = 3 * 1024 * 1024
const MAX_SHARD = 2 * 1024 * 1024
const MAX_HOLES = 60_000
const fail = (message: string): never => {
  throw new Error(message)
}
function object(value: unknown): Record<string, unknown> {
  if (!value || typeof value !== 'object' || Array.isArray(value)) return fail('Invalid streamed catalog object.')
  return value as Record<string, unknown>
}
const integer = (value: unknown): value is number =>
  typeof value === 'number' && Number.isSafeInteger(value) && value >= 0
const numeric = (value: unknown): value is number | null =>
  value === null || (typeof value === 'number' && Number.isFinite(value))
const positive = (value: unknown): value is number => integer(value) && value > 0
function hash(value: unknown): string {
  if (typeof value !== 'string' || !SHA.test(value)) return fail('Missing immutable source checksum.')
  return value
}
function receipt(value: unknown, max: number): FileReceipt {
  const row = object(value)
  if (!positive(row.bytes) || row.bytes > max) return fail('Catalog file is too large or has an invalid size.')
  return { bytes: row.bytes, sha256: hash(row.sha256) }
}
export function parseManifest(value: unknown): StreamManifest {
  const row = object(value)
  if (row.format !== 'pgmaps-drillhole-stream-v1') return fail('Unsupported streamed catalog version.')
  if (!positive(row.marker_count) || row.marker_count > MAX_HOLES) return fail('Invalid collar count.')
  const source = object(row.source_table_ids)
  const shards = object(row.shards)
  const checked: Record<string, FileReceipt> = Object.create(null)
  for (const [key, file] of Object.entries(shards)) {
    if (!/^\d{3}$/.test(key) || Number(key) > 255) return fail('Invalid shard key.')
    checked[key] = receipt(file, MAX_SHARD)
  }
  if (!Object.keys(checked).length) return fail('The catalog has no detail shards.')
  return {
    format: 'pgmaps-drillhole-stream-v1',
    release_id: hash(row.release_id),
    marker_count: row.marker_count,
    source_table_ids: {
      bc_collars: hash(source.bc_collars),
      bc_assays: hash(source.bc_assays),
      bc_logs: hash(source.bc_logs),
    },
    markers: receipt(row.markers, MAX_MARKERS),
    shards: checked,
  }
}
export function catalogUrl(input: string, base: string): URL {
  const url = new URL(input.trim(), base)
  // Explicit HTTPS, or HTTP only on local development; no embedded credentials, tokens or redirects.
  if (
    (url.protocol !== 'https:' && !(url.protocol === 'http:' && ['localhost', '127.0.0.1'].includes(url.hostname))) ||
    url.username ||
    url.password ||
    url.search ||
    url.hash ||
    !url.pathname.endsWith('/manifest.json')
  )
    return fail('Enter a HTTPS manifest.json URL without credentials or query parameters.')
  return url
}
async function readBytes(
  url: URL,
  maxBytes: number,
  expected: FileReceipt | undefined,
  signal?: AbortSignal,
): Promise<Uint8Array> {
  const response = await fetch(url, {
    credentials: 'omit',
    redirect: 'error',
    signal,
    cache: expected ? 'force-cache' : 'no-cache',
  })
  if (!response.ok || !response.body) {
    if (response.status === 429)
      return fail('The data host reached its usage allowance. Try again later or use cached data.')
    return fail('The catalog or requested detail could not be downloaded.')
  }
  if (!response.headers.get('content-type')?.includes('json')) return fail('The host did not return JSON.')
  const reader = response.body.getReader()
  const chunks: Uint8Array[] = []
  let size = 0
  try {
    while (true) {
      const read = await reader.read()
      if (read.done) break
      size += read.value.byteLength
      if (size > maxBytes || (expected && size > expected.bytes)) {
        await reader.cancel()
        return fail('The response exceeded its declared byte limit.')
      }
      chunks.push(read.value)
    }
  } finally {
    reader.releaseLock()
  }
  if (expected && size !== expected.bytes) return fail('The response did not match its declared size.')
  const bytes = new Uint8Array(size)
  let offset = 0
  for (const chunk of chunks) {
    bytes.set(chunk, offset)
    offset += chunk.byteLength
  }
  if (expected) {
    const digest = new Uint8Array(await crypto.subtle.digest('SHA-256', bytes))
    const actual = Array.from(digest, (byte) => byte.toString(16).padStart(2, '0')).join('')
    if (actual !== expected.sha256) return fail('The response checksum did not match this dated catalog.')
  }
  return bytes
}
async function readJson(url: URL, max: number, expected?: FileReceipt, signal?: AbortSignal) {
  const bytes = await readBytes(url, max, expected, signal)
  return JSON.parse(new TextDecoder('utf-8', { fatal: true }).decode(bytes)) as unknown
}
const n = (value: unknown) => typeof value === 'number' && Number.isFinite(value)
function collar(value: unknown): Collar {
  if (
    !Array.isArray(value) ||
    value.length !== 9 ||
    !integer(value[0]) ||
    !integer(value[1]) ||
    !n(value[2]) ||
    value[2] < -180 ||
    value[2] > 180 ||
    !n(value[3]) ||
    value[3] < -85.051129 ||
    value[3] > 85.051129 ||
    !numeric(value[4]) ||
    !numeric(value[5]) ||
    !integer(value[6]) ||
    !integer(value[7]) ||
    !integer(value[8])
  )
    return fail('Invalid collar record in catalog.')
  return value as Collar
}
export const shardOf = (id: number) => String(id % 256).padStart(3, '0')
function details(value: unknown, expected: Collar): DrillholeDetail {
  const row = object(value)
  const actual = collar(row.c)
  if (actual.some((v, i) => v !== expected[i])) return fail('Detail belongs to a different collar or release.')
  if (!Array.isArray(row.a) || !Array.isArray(row.g) || row.a.length !== expected[6] || row.g.length !== expected[7])
    return fail('Detail intervals do not match the catalog counts.')
  for (const x of row.a) {
    if (!Array.isArray(x) || x.length !== 9 || !x.slice(0, 8).every(numeric) || !integer(x[8]))
      return fail('Invalid assay interval.')
  }
  for (const x of row.g) {
    if (
      !Array.isArray(x) ||
      x.length !== 5 ||
      !x.slice(0, 3).every(numeric) ||
      !(x[3] === null || typeof x[3] === 'string') ||
      !integer(x[4])
    )
      return fail('Invalid geology interval.')
  }
  return { c: actual, a: row.a as AssayRow[], g: row.g as LogRow[] }
}
export type StreamCatalog = {
  manifest: StreamManifest
  collars: Collar[]
  select: (id: number, signal?: AbortSignal) => Promise<DrillholeDetail>
}
export async function openStreamCatalog(input: string, base: string, signal?: AbortSignal): Promise<StreamCatalog> {
  const url = catalogUrl(input, base)
  const manifest = parseManifest(await readJson(url, MAX_MANIFEST, undefined, signal))
  const raw = await readJson(new URL('markers.json', url), MAX_MARKERS, manifest.markers, signal)
  if (!Array.isArray(raw) || raw.length !== manifest.marker_count)
    return fail('Marker count does not match the catalog.')
  const collars = raw.map(collar)
  const byId = new Map(collars.map((c) => [c[0], c]))
  if (byId.size !== collars.length || collars.some((c) => !manifest.shards[shardOf(c[0])]))
    return fail('Catalog contains duplicate collars or missing detail shards.')
  // Small bounded session-local cache. Browser HTTP cache can also serve immutable shards offline.
  const cached = new Map<string, Record<string, unknown>>()
  return {
    manifest,
    collars,
    async select(id, signal) {
      const expected = byId.get(id)
      if (!expected) return fail('Unknown collar ID.')
      const key = shardOf(id)
      let shard = cached.get(key)
      if (shard) {
        cached.delete(key)
      } else {
        shard = object(await readJson(new URL('shards/' + key + '.json', url), MAX_SHARD, manifest.shards[key], signal))
      }
      cached.set(key, shard)
      if (cached.size > 8) cached.delete(cached.keys().next().value!)
      return details(shard[String(id)], expected)
    },
  }
}

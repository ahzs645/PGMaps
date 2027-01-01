import proj4, { type Converter } from 'proj4'
import type { FeatureCollection, Polygon } from 'geojson'
import {
  checkCopcBlock,
  COPC_INDEX_LIMITS,
  matchCopcFiles,
  parseCopcIndex,
  type CopcBlock,
  type CopcIndex,
} from '@pgmaps/geo-toolkit/point-clouds/copc-index'
import { projectionDefinition } from '@/lib/geo/projectedCrs'
import { lasWktCrs, pointCloudRecords, readPointCloudHeader } from '@/lib/lidar/lasHeader'
import { inspectLas, type LasSlices } from '@/lib/lidar/lasInspect'
import type { FetchFn } from '@/lib/state/services'
import { fileSurvey, regionSurvey, type SurveyReview } from '../survey'
import type { Bounds, PointSource } from './types'

export type RegionSource = { files: File[] } | { url: string }
export interface Region {
  index: CopcIndex
  source: { files: Map<string, File> } | { base: string }
  grid: FeatureCollection<Polygon, { id: string; available: boolean }>
  extent: Bounds
}
export const indexName = (name: string) => /^(?:blocks-)?index\.json$/i.test(name)
export function indexAddress(text: string) {
  let url: URL
  try {
    url = new URL(text)
  } catch {
    return undefined
  }
  if (!indexName(url.pathname.split('/').pop() ?? '')) return undefined
  if (url.protocol !== 'https:' || url.username || url.password || url.hash)
    throw Error('Use an HTTPS index URL without embedded credentials or a fragment.')
  return url
}
export const blockAvailable = (region: Region, block: CopcBlock) =>
  !('files' in region.source) || region.source.files.has(block.file)
const path = (f: File) => f.webkitRelativePath || f.name

/** A folder may include nested per-sheet indexes. Only its shallowest index owns the paths. */
function localSelection(files: File[]) {
  const indexes = files
    .filter((f) => indexName(f.name))
    .sort((a, b) => path(a).split('/').length - path(b).split('/').length)
  if (!indexes.length) throw Error('Choose a folder containing index.json and its COPC blocks.')
  const manifest = indexes[0]
  if (indexes[1] && path(indexes[1]).split('/').length === path(manifest).split('/').length)
    throw Error('Choose one regional index or a single sheet folder.')
  const directory = path(manifest).slice(0, -manifest.name.length)
  const selected = new Map<string, File>()
  for (const file of files) {
    const name = path(file)
    if (!name.startsWith(directory) || !file.name.toLowerCase().endsWith('.copc.laz')) continue
    const key = name.slice(directory.length)
    if (selected.has(key)) throw Error('Two selected COPC files have the same relative path.')
    selected.set(key, file)
  }
  return { manifest, selected }
}

const network: RequestInit = {
  credentials: 'omit',
  redirect: 'error',
  referrerPolicy: 'no-referrer',
  cache: 'no-store',
}
async function readBounded(response: Response, max: number, signal: AbortSignal) {
  if (!response.body || Number(response.headers.get('Content-Length')) > max) {
    await response.body?.cancel()
    throw Error('Missing or oversized response for the COPC index or byte range.')
  }
  const reader = response.body.getReader()
  const stop = () => void reader.cancel().catch(() => {})
  signal.addEventListener('abort', stop, { once: true })
  const chunks: Uint8Array[] = []
  let length = 0
  try {
    while (true) {
      signal.throwIfAborted()
      const { done, value } = await reader.read()
      signal.throwIfAborted()
      if (done) break
      length += value.length
      if (length > max) throw Error('The COPC response exceeded the read limit.')
      chunks.push(value)
    }
  } finally {
    signal.removeEventListener('abort', stop)
    await reader.cancel().catch(() => {})
    reader.releaseLock()
  }
  const bytes = new Uint8Array(length)
  let offset = 0
  for (const chunk of chunks) {
    bytes.set(chunk, offset)
    offset += chunk.length
  }
  return bytes.buffer
}

function decode(buffer: ArrayBuffer) {
  let data: unknown
  try {
    data = JSON.parse(new TextDecoder('utf-8', { fatal: true }).decode(buffer))
  } catch {
    throw Error('Could not read the COPC index as JSON.')
  }
  return parseCopcIndex(data)
}

function mapped(index: CopcIndex, source: Region['source']): Region {
  const projections = new Map<string, { project: Converter; epsg: number; verticalEpsg?: number }>()
  const extent: Bounds = [Infinity, Infinity, -Infinity, -Infinity]
  const features: Region['grid']['features'] = index.files.map((block) => {
    let system = projections.get(block.crs)
    if (!system) {
      const parsed = lasWktCrs(block.crs)
      const epsg = parsed.epsg ?? block.horizontalEpsg
      if (!epsg) throw Error('COPC grid entries require a projected EPSG code.')
      system = {
        project: proj4(projectionDefinition(epsg), 'EPSG:4326'),
        epsg,
        verticalEpsg: parsed.verticalEpsg ?? undefined,
      }
      projections.set(block.crs, system)
    }
    if (
      (block.horizontalEpsg && block.horizontalEpsg !== system.epsg) ||
      (block.verticalEpsg && system.verticalEpsg && block.verticalEpsg !== system.verticalEpsg)
    )
      throw Error('The COPC index has conflicting coordinate systems.')
    // Legacy PDAL indexes declare the compound system only in WKT.
    block.horizontalEpsg = system.epsg
    block.verticalEpsg ??= system.verticalEpsg
    const [w, s, e, n] = block.bounds
    const ring = [
      [w, s],
      [e, s],
      [e, n],
      [w, n],
      [w, s],
    ].map((xy) => {
      const [lng, lat] = system.project.forward(xy)
      if (!Number.isFinite(lng) || !Number.isFinite(lat) || Math.abs(lng) > 180 || Math.abs(lat) > 85)
        throw Error('An indexed block falls outside the map. Check the CRS.')
      extent[0] = Math.min(extent[0], lng)
      extent[1] = Math.min(extent[1], lat)
      extent[2] = Math.max(extent[2], lng)
      extent[3] = Math.max(extent[3], lat)
      return [lng, lat]
    })
    return {
      type: 'Feature',
      properties: { id: block.file, available: !('files' in source) || source.files.has(block.file) },
      geometry: { type: 'Polygon', coordinates: [ring] },
    }
  })
  return { index, source, grid: { type: 'FeatureCollection', features }, extent }
}

export async function readRegion(source: RegionSource, fetch: FetchFn, signal: AbortSignal): Promise<Region> {
  signal.throwIfAborted()
  if ('files' in source) {
    const { manifest, selected } = localSelection(source.files)
    if (!manifest.size || manifest.size > COPC_INDEX_LIMITS.bytes) throw Error('Choose a non-empty index up to 16 MiB.')
    const raw = await manifest.slice(0, manifest.size).arrayBuffer()
    signal.throwIfAborted()
    const index = decode(raw)
    return mapped(index, { files: matchCopcFiles(index, selected) })
  }
  const url = indexAddress(source.url)
  if (!url) throw Error('Use an HTTPS address ending in index.json.')
  const response = await fetch(url.href, { ...network, signal })
  if (response.status !== 200 || response.redirected) {
    await response.body?.cancel()
    throw Error('Cannot open the index. Check HTTPS, CORS and the file address.')
  }
  const index = decode(await readBounded(response, COPC_INDEX_LIMITS.bytes, signal))
  return mapped(index, { base: new URL('.', url).href })
}

/** Indexed files must match the declared size on every read. A standalone URL has no
 * manifest and some older hosts allow ranges without exposing Content-Range to JS. */
function remoteSlices(
  url: string,
  indexedSize: number | undefined,
  fetch: FetchFn,
  signal: AbortSignal,
): LasSlices & { readonly reportedSize?: number } {
  let size = indexedSize
  let reportedSize: number | undefined
  const indexed = indexedSize !== undefined
  return {
    get reportedSize() {
      return reportedSize
    },
    get size() {
      return size ?? Number.MAX_SAFE_INTEGER
    },
    slice: (start, end) => ({
      arrayBuffer: async () => {
        const last = Math.min(end, size ?? end) - 1
        if (start < 0 || last < start || last - start + 1 > COPC_INDEX_LIMITS.bytes)
          throw Error('Invalid COPC byte range.')
        signal.throwIfAborted()
        const response = await fetch(url, {
          ...network,
          redirect: indexed ? 'error' : 'follow',
          signal,
          headers: { Range: 'bytes=' + start + '-' + last },
        })
        const header = response.headers.get('Content-Range')
        const match = header?.match(/^bytes (\d+)-(\d+)\/(\d+|\*)$/i)
        const total = match && match[3] !== '*' ? Number(match[3]) : undefined
        const limit = Math.min(end, size ?? total ?? end) - 1
        if (
          response.status !== 206 ||
          (indexed && (response.redirected || total !== indexedSize)) ||
          (header !== null && (!match || Number(match[1]) !== start || Number(match[2]) !== limit)) ||
          (total !== undefined &&
            (!Number.isSafeInteger(total) || total <= start || (size !== undefined && total !== size)))
        ) {
          await response.body?.cancel()
          throw Error(
            indexed
              ? 'COPC needs HTTP 206 byte ranges and an exposed, matching Content-Range header. Check CORS and file size.'
              : 'COPC needs HTTP 206 byte ranges. Check server range support and the file address.',
          )
        }
        const length = response.headers.get('Content-Length')
        const bytes = await readBounded(response, limit - start + 1, signal)
        // A direct file can be smaller than copc.js's first 64 KiB request.
        const shortFile = start === 0 && header === null && !size && bytes.byteLength >= 375 && bytes.byteLength < end
        if (
          (length !== null && Number(length) !== bytes.byteLength) ||
          (!shortFile && bytes.byteLength !== limit - start + 1)
        )
          throw Error('The server returned a truncated COPC range.')
        size ??= shortFile ? bytes.byteLength : total
        reportedSize ??= total
        return bytes
      },
    }),
  }
}

/** Use only complete records in the decoder's first range. A later CRS stays unknown.
 * An inferred short read is useful to the decoder but is not a reported file size. */
function directSurvey(prefix: ArrayBuffer, bytes?: number): SurveyReview | undefined {
  try {
    const header = readPointCloudHeader(prefix, { headerOnly: true })
    if (header.version !== '1.4' || !header.compressed || !header.points) return
    const copc = pointCloudRecords(prefix).some((v) => v.user === 'copc' && v.record === 1)
    if (copc) return { ...fileSurvey({ ...header, format: header.pointFormat, copc }, bytes), scope: 'stream' }
  } catch {
    // Inspection is optional. Let the streaming decoder handle unsupported headers.
  }
}

/** Probe with the same first range as copc.js, then let the decoder reuse the prefix.
 * Never let an ordinary URL bypass the bounded reader or trigger a full-download retry. */
export async function directCopc(
  url: string,
  fetch: FetchFn,
  signal: AbortSignal,
  onSurvey?: (survey: SurveyReview) => void,
): Promise<LasSlices> {
  const source = remoteSlices(url, undefined, fetch, signal)
  const prefix = await source.slice(0, 64 * 1024).arrayBuffer()
  signal.throwIfAborted()
  if (prefix.byteLength < 64 * 1024) {
    // Even with hidden range headers, a short file must contain the point data
    // and any LAS 1.4 extended metadata advertised in its public header.
    const header = new DataView(prefix)
    if (
      prefix.byteLength < 375 ||
      header.getUint32(96, true) >= prefix.byteLength ||
      (header.getUint32(243, true) > 0 && header.getBigUint64(235, true) + 60n > BigInt(prefix.byteLength))
    )
      throw Error('The server returned a truncated COPC range.')
  }
  if (onSurvey) {
    const survey = directSurvey(prefix, source.reportedSize)
    if (survey) onSurvey(survey)
  }
  return {
    get size() {
      return source.size
    },
    slice: (start, end) =>
      end <= prefix.byteLength ? { arrayBuffer: async () => prefix.slice(start, end) } : source.slice(start, end),
  }
}

export async function regionalPoint(
  region: Region,
  key: string,
  fetch: FetchFn,
  signal: AbortSignal,
): Promise<PointSource> {
  signal.throwIfAborted()
  const block = region.index.files.find((b) => b.file === key)
  if (!block || !blockAvailable(region, block)) throw Error('This block is missing from the chosen folder.')
  const file = 'files' in region.source ? region.source.files.get(key) : undefined
  const url = 'base' in region.source ? new URL(block.file, region.source.base).href : undefined
  const source = file ?? remoteSlices(url!, block.bytes, fetch, signal)
  const header = await inspectLas(source, signal)
  signal.throwIfAborted()
  checkCopcBlock(block, { ...header, bytes: source.size })
  if (!header.compressed || !header.originalRow)
    throw Error('The indexed COPC requires compressed records and a uint32 original_row field.')
  return {
    kind: 'copc',
    id: crypto.randomUUID(),
    name: block.file.split('/').pop()!.slice(0, 240),
    pointCount: block.points,
    regionalBlock: key,
    remoteSlices: url ? (signal) => remoteSlices(url, block.bytes, fetch, signal) : undefined,
    file,
    url,
    survey: regionSurvey(region.index, 'files' in region.source ? region.source.files.size : undefined, block),
  }
}

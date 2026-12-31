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
import { recordsCrs } from '@/lib/lidar/lasHeader'
import { inspectLas, type LasSlices } from '@/lib/lidar/lasInspect'
import type { FetchFn } from '@/lib/state/services'
import { regionSurvey } from '../survey'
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
  const chunks: Uint8Array[] = []
  let length = 0
  try {
    while (true) {
      signal.throwIfAborted()
      const { done, value } = await reader.read()
      if (done) break
      length += value.length
      if (length > max) throw Error('The COPC response exceeded the read limit.')
      chunks.push(value)
    }
  } finally {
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
      const parsed = recordsCrs([{ user: 'LASF_Projection', record: 2112, data: new TextEncoder().encode(block.crs) }])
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

/** Require the same byte-range contract for the header, hierarchy and each compressed node. */
function remoteSlices(url: string, size: number, fetch: FetchFn, signal: AbortSignal): LasSlices {
  return {
    size,
    slice: (start, end) => ({
      arrayBuffer: async () => {
        const last = Math.min(end, size) - 1
        if (start < 0 || last < start || last - start + 1 > COPC_INDEX_LIMITS.bytes)
          throw Error('Invalid COPC byte range.')
        signal.throwIfAborted()
        const response = await fetch(url, { ...network, signal, headers: { Range: 'bytes=' + start + '-' + last } })
        if (
          response.status !== 206 ||
          response.redirected ||
          response.headers.get('Content-Range') !== 'bytes ' + start + '-' + last + '/' + size
        ) {
          await response.body?.cancel()
          throw Error(
            'COPC needs HTTP 206 byte ranges and an exposed, matching Content-Range header. Check CORS and file size.',
          )
        }
        const bytes = await readBounded(response, last - start + 1, signal)
        if (bytes.byteLength !== last - start + 1) throw Error('The server returned a truncated COPC range.')
        return bytes
      },
    }),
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

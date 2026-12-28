import { Gunzip, strFromU8 } from 'fflate'
import { PMTILES_HEADER_BYTES, readPmtilesHeader, validBounds } from '../fieldNotes/streetTiles'
import { storedDirectory } from '../storedZip'
import { indexReader, maxIndexBytes, maxIndexLine, type HikingGroups } from './miniMapIndex'
import { miniMapColour, restoreTrailPalette, trailOpacity, trailWidth } from './miniMapStyle'
import { tileTrailDetails } from './trailDetails'
import { estimateOf, type RatingId } from './trailRatings'
import type { MapBounds } from './places'
import { crc32 } from '@/lib/bytes'

export const MAX_MINI_APP_BYTES = 200 * 1024 * 1024
export interface MiniAppLayer {
  id: string
  label: string
  color: string
  geometry: 'line' | 'point' | 'polygon'
  count: number
  visible: boolean
  hiking?: boolean
  dashed?: boolean
  palette?: { label: string; color: string }[]
}
export interface MiniAppManifest {
  format: 'pgmaps-minimap-v1' | 'pgmaps-minimap-v2'
  id: string
  revision?: number
  title: string
  description: string
  attribution: string
  bounds: MapBounds
  layers: MiniAppLayer[]
}
export interface MiniAppSource {
  size: number
  read(offset: number, length: number): Uint8Array | Promise<Uint8Array>
}
export interface OpenMiniApp {
  manifest: MiniAppManifest
  hiking?: HikingGroups
  offset: number
  length: number
  index?: { offset: number; length: number }
}

function check(
  ok: unknown,
  message = 'Invalid mini map. Choose a PGMaps ZIP with a manifest and vector map.',
): asserts ok {
  if (!ok) throw Error(message)
}

function fields(value: unknown, allowed: string[]): asserts value is Record<string, unknown> {
  check(
    !!value &&
      typeof value === 'object' &&
      !Array.isArray(value) &&
      Object.keys(value).length === allowed.length &&
      allowed.every((k) => Object.prototype.hasOwnProperty.call(value, k)),
    'Missing or unsupported mini map settings.',
  )
}
function text(value: unknown, max = 128) {
  check(
    typeof value === 'string' &&
      value.trim().length > 0 &&
      value.length <= max &&
      !/[<>\p{Cc}]/u.test(value.replace(/\r?\n/g, '')),
    'Invalid mini map text.',
  )
  return value.trim()
}
export function validMiniMapId(value: unknown): value is string {
  return typeof value === 'string' && value.length <= 64 && /^[a-z0-9]+(?:-[a-z0-9]+)*$/.test(value)
}
function slug(value: unknown) {
  check(validMiniMapId(value), 'Use lowercase letters, numbers and hyphens for mini map and layer IDs.')
  return value
}
export function parseMiniAppManifest(input: unknown): MiniAppManifest {
  const keys = ['format', 'id', 'title', 'description', 'attribution', 'bounds', 'layers']
  if (input && typeof input === 'object' && 'revision' in input) keys.push('revision')
  fields(input, keys)
  const revision = input.revision
  check(
    revision === undefined || (typeof revision === 'number' && Number.isSafeInteger(revision) && revision > 0),
    'Invalid mini map revision.',
  )
  const indexed = input.format === 'pgmaps-minimap-v2'
  check(
    indexed || input.format === 'pgmaps-minimap-v1' || input.format === 'pgmaps-miniapp-v1',
    'Unsupported mini map version.',
  )
  const bounds = input.bounds as MapBounds
  check(validBounds(bounds), 'Invalid mini map bounds.')
  check(
    Array.isArray(input.layers) && input.layers.length > 0 && input.layers.length <= 32,
    'A mini map needs 1 to 32 layers.',
  )
  const ids = new Set<string>()
  const packageId = slug(input.id)
  const swatches = new Map<string, string>()
  const layers = input.layers.map((item: unknown): MiniAppLayer => {
    const keys = ['id', 'label', 'color', 'geometry', 'count', 'visible']
    if (indexed && item && typeof item === 'object') {
      if ('hiking' in item) keys.push('hiking')
      if ('dashed' in item) keys.push('dashed')
      if ('palette' in item) keys.push('palette')
    }
    fields(item, keys)
    const id = slug(item.id)
    check(!ids.has(id), 'Duplicate layer ID.')
    ids.add(id)
    const { geometry, count, color, visible } = item
    check(geometry === 'line' || geometry === 'point' || geometry === 'polygon', 'Unsupported layer geometry.')
    check(typeof color === 'string' && /^#[a-f0-9]{6}$/i.test(color), 'Invalid layer colour.')
    check(
      typeof visible === 'boolean' && typeof count === 'number' && Number.isSafeInteger(count) && count >= 0,
      'Invalid layer visibility or count.',
    )
    const layer: MiniAppLayer = { id, label: text(item.label), geometry, count, color, visible }
    if ('hiking' in item) {
      check(geometry === 'line' && item.hiking === true)
      layer.hiking = true
    }
    if ('dashed' in item) {
      check(geometry === 'line' && typeof item.dashed === 'boolean')
      layer.dashed = item.dashed
    }
    if ('palette' in item) {
      check(geometry === 'line' && Array.isArray(item.palette) && item.palette.length >= 1 && item.palette.length <= 32)
      const used = new Set<string>()
      layer.palette = item.palette.map((swatch: unknown) => {
        fields(swatch, ['label', 'color'])
        const label = text(swatch.label, 64)
        const color = swatch.color
        check(
          typeof color === 'string' &&
            /^#[a-f0-9]{6}$/i.test(color) &&
            !used.has(label) &&
            (!swatches.has(label) || swatches.get(label) === color),
          'Invalid difficulty colour or label.',
        )
        used.add(label)
        swatches.set(label, color)
        check(swatches.size <= 32)
        return { label, color }
      })
    }
    restoreTrailPalette(packageId, layer)
    return layer
  })
  check(
    layers.some((layer) => layer.visible),
    'Enable at least one layer in the manifest.',
  )
  return {
    format: indexed ? 'pgmaps-minimap-v2' : 'pgmaps-minimap-v1',
    id: packageId,
    ...(revision === undefined ? {} : { revision }),
    title: text(input.title),
    description: text(input.description, 2000),
    attribution: text(input.attribution, 2000),
    bounds,
    layers,
  }
}

export function miniAppUrl(raw: string, allowLocalhost = false, developmentOrigin?: string): string {
  const value = raw.trim()
  const message = 'Enter a direct HTTPS link to a mini map ZIP.'
  check(/^https?:\/\/[^/]/i.test(value) && !/[\s\\]/.test(value), message)
  let url: URL
  try {
    url = new URL(value)
  } catch {
    throw Error(message)
  }
  const local =
    allowLocalhost &&
    (['localhost', '127.0.0.1', '[::1]'].includes(url.hostname) ||
      (developmentOrigin && url.origin === developmentOrigin && url.pathname.endsWith('.pgmaps.zip')))
  check(
    url.hostname &&
      !url.username &&
      !url.password &&
      (url.protocol === 'https:' || (local && url.protocol === 'http:')),
    message,
  )
  return url.href
}

function json(bytes: Uint8Array): unknown {
  try {
    return JSON.parse(strFromU8(bytes))
  } catch {
    throw Error('Unreadable mini map JSON.')
  }
}

function metadata(bytes: Uint8Array, compressed: boolean) {
  if (!compressed) return json(bytes)
  return json(boundedGunzip(bytes, 2 * 1024 * 1024, 'Map metadata exceeds 2 MiB.'))
}

export function boundedGunzip(bytes: Uint8Array, limit: number, message: string) {
  // Feed small slices so a highly compressed block cannot allocate an unbounded output.
  const blocks: Uint8Array[] = []
  let size = 0
  const gunzip = new Gunzip((chunk) => {
    size += chunk.length
    check(size <= limit, message)
    blocks.push(chunk)
  })
  for (let i = 0; i < bytes.length; i += 1024) gunzip.push(bytes.subarray(i, i + 1024), i + 1024 >= bytes.length)
  const data = new Uint8Array(size)
  let pos = 0
  for (const block of blocks) {
    data.set(block, pos)
    pos += block.length
  }
  return data
}

/** Read a saved ZIP's identity without loading its tiles or search index. */
export async function miniMapDirectory(source: MiniAppSource) {
  check(
    Number.isSafeInteger(source.size) && source.size > 22 && source.size <= MAX_MINI_APP_BYTES,
    'Choose a mini map ZIP up to 200 MiB.',
  )
  async function read(start: number, length: number) {
    check(start >= 0 && length > 0 && start + length <= source.size)
    const data = await source.read(start, length)
    check(data.byteLength === length, 'Incomplete mini map download.')
    return data
  }
  const reader = storedDirectory(source.size, 3, check)
  let next = reader.next()
  while (!next.done) {
    const { start, end } = next.value
    next = reader.next(await read(start, end - start))
  }
  const info = next.value.get('manifest.json'),
    map = next.value.get('map.pmtiles')
  check(info && map && info.end - info.start <= 65536 && map.end - map.start >= PMTILES_HEADER_BYTES)
  const bytes = await read(info.start, info.end - info.start)
  check(crc32(bytes) === info.checksum, 'Damaged mini map manifest.')
  const manifest = parseMiniAppManifest(json(bytes))
  const index = next.value.get('index.ndjson')
  const indexed = manifest.format === 'pgmaps-minimap-v2'
  check(
    next.value.size === (indexed ? 3 : 2) && (!indexed || (index && index.end - index.start <= maxIndexBytes)),
    'Incorrect files for this mini map version.',
  )
  return { manifest, map, index, read }
}

/** Read only the known entries for this package version. A native caller can stream into a temporary file.
 * Commit it only once the entire archive has passed validation, including every CRC. */
export async function readMiniApp(
  source: MiniAppSource,
  onTileChunk?: (chunk: Uint8Array) => void | Promise<void>,
  onIndexChunk?: (chunk: Uint8Array) => void | Promise<void>,
): Promise<OpenMiniApp> {
  const { manifest, map, index, read } = await miniMapDirectory(source)
  const offset = map.start,
    length = map.end - offset
  const header = await read(offset, PMTILES_HEADER_BYTES)
  const { tileType, minZoom, maxZoom, bounds } = readPmtilesHeader(header)
  check(
    tileType === 'mvt' &&
      minZoom <= maxZoom &&
      maxZoom <= 25 &&
      validBounds(bounds) &&
      [1, 2].includes(header[97]) &&
      [1, 2].includes(header[98]),
    'Use PMTiles v3 vector tiles with gzip or no compression.',
  )
  const view = new DataView(header.buffer, header.byteOffset, header.byteLength)
  const u64 = (at: number) => view.getUint32(at, true) + view.getUint32(at + 4, true) * 2 ** 32
  let previous = PMTILES_HEADER_BYTES
  for (const at of [8, 24, 40, 56]) {
    const start = u64(at),
      n = u64(at + 8)
    if (at === 40 && n === 0) continue
    check(n > 0 && start >= previous && start + n <= length, 'Invalid map section.')
    previous = start + n
  }
  check(u64(32) <= 512 * 1024, 'Map metadata is too large.')
  const meta = metadata(await read(offset + u64(24), u64(32)), header[97] === 2)
  check(
    meta && typeof meta === 'object' && 'vector_layers' in meta && Array.isArray(meta.vector_layers),
    'Missing map layers.',
  )
  const names = new Set(
    meta.vector_layers.map((item: unknown) => (item && typeof item === 'object' && 'id' in item ? item.id : null)),
  )
  check(
    names.size === meta.vector_layers.length &&
      names.size === manifest.layers.length &&
      manifest.layers.every((layer) => names.has(layer.id)),
    'The legend does not match the map layers.',
  )
  let checksum = 0
  for (let start = offset; start < map.end; start += 512 * 1024) {
    const chunk = await read(start, Math.min(512 * 1024, map.end - start))
    checksum = crc32(chunk, checksum)
    await onTileChunk?.(chunk)
  }
  check(checksum === map.checksum, 'Damaged mini map. Download the ZIP again.')
  if (!index) return { manifest, offset, length }
  // Preserve UTF-8 across chunk boundaries by splitting only on LF. Validate
  // in bounded batches and keep the original byte range for web File.slice().
  const validator = indexReader(manifest)
  let remainder = new Uint8Array(0)
  let sum = 0
  for (let start = index.start; start < index.end; start += 128 * 1024) {
    const chunk = await read(start, Math.min(128 * 1024, index.end - start))
    sum = crc32(chunk, sum)
    const data = new Uint8Array(remainder.length + chunk.length)
    data.set(remainder)
    data.set(chunk, remainder.length)
    const end = start + chunk.length === index.end ? data.length : data.lastIndexOf(10) + 1
    check(data.length - end <= maxIndexLine, 'Oversized mini map record.')
    await validator.read(strFromU8(data.subarray(0, end)))
    remainder = data.slice(end)
    await onIndexChunk?.(chunk)
  }
  check(sum === index.checksum, 'Damaged mini map search index.')
  const hiking = validator.finish()
  return { manifest, offset, length, hiking, index: { offset: index.start, length: index.end - index.start } }
}

export function initialHidden(manifest: MiniAppManifest) {
  return manifest.layers.filter((layer) => !layer.visible).map((layer) => layer.id)
}
export function toggleMiniAppLayer(hidden: readonly string[], id: string) {
  return hidden.includes(id) ? hidden.filter((other) => other !== id) : [...hidden, id]
}
export function miniAppLegend(manifest: MiniAppManifest, hidden: readonly string[], rating: RatingId = 'effort') {
  return manifest.layers.map((layer) => ({
    ...layer,
    swatches: (layer.hiking ? estimateOf(rating)?.scale : undefined) ?? layer.palette,
    hidden: hidden.includes(layer.id),
  }))
}
export function miniAppPaint(layer: MiniAppLayer, hiking?: HikingGroups, rating: RatingId = 'effort') {
  const trail = layer.hiking || !!layer.palette?.length
  if (layer.geometry === 'line')
    return {
      'line-color': miniMapColour(layer, hiking, rating),
      'line-width': trail ? trailWidth : 2.5,
      'line-opacity': trail ? trailOpacity : 0.9,
      ...(layer.dashed ? { 'line-dasharray': [3, 2] } : {}),
    }
  if (layer.geometry === 'point')
    return {
      'circle-color': layer.color,
      'circle-radius': 5,
      'circle-stroke-color': '#ffffff',
      'circle-stroke-width': 1,
    }
  return { 'fill-color': layer.color, 'fill-opacity': 0.4, 'fill-outline-color': layer.color }
}

/** Only display plain scalar properties. The original IDs stay in the vector tiles. */
export function miniAppFeature(properties: Record<string, unknown>, fallback: string) {
  const label = (v: unknown) => (typeof v === 'string' || typeof v === 'number' ? String(v).trim().slice(0, 300) : '')
  return {
    name: label(properties.name) || label(properties.layer_label) || fallback,
    trail: tileTrailDetails(properties.trail),
    source: label(properties.source_label) || label(properties.source),
    quality: label(properties.quality_label) || label(properties.quality),
    difficulty: label(properties.difficulty),
    activities: label(properties.activities),
    region: label(properties.region),
    lengthM: typeof properties.length_m === 'number' && properties.length_m > 0 ? properties.length_m : 0,
  }
}

export type MiniMapView = { center: [number, number]; zoom: number; bearing: number; pitch: number }

/** An explicit switch takes precedence over GPS. Unrelated maps open at full extent. */
export function switchMiniMapView([w, s, e, n]: MapBounds, view?: MiniMapView): MiniMapView | undefined {
  if (!view) return
  const [x, y] = view.center
  if (![x, y, view.zoom, view.bearing, view.pitch].every(Number.isFinite)) return
  const lon = x >= -180 && x <= 180 ? x : ((((x + 180) % 360) + 360) % 360) - 180
  if (lon < w || lon > e || y < s || y > n) return
  return { ...view, center: [lon, y] }
}

/** Only a recent device fix within the map can override the initial full extent.
 * A coarse position starts farther out. This camera is never stored in the ZIP. */
export const miniMapLocationWait = 5000
export const miniMapLocationAge = 60000
export function miniMapCamera(
  bounds: MapBounds,
  fix: { lon: number; lat: number; at: number; accuracyM: number | null } | null,
  now: number,
): { center: [number, number]; zoom: number } | undefined {
  if (!fix) return
  const { lon, lat, at, accuracyM } = fix
  if (
    ![lon, lat, at, now].every(Number.isFinite) ||
    now - at > miniMapLocationAge ||
    at - now > 5000 ||
    lon < bounds[0] ||
    lon > bounds[2] ||
    lat < bounds[1] ||
    lat > bounds[3]
  )
    return
  const radius = accuracyM ?? 0
  if (!Number.isFinite(radius) || radius < 0 || radius > 25000) return
  return { center: [lon, lat], zoom: radius > 5000 ? 8 : radius > 1000 ? 10 : 12 }
}

import * as maplibregl from 'maplibre-gl'
import { VectorTile } from '@mapbox/vector-tile'
import Pbf from 'pbf'
import type { TrailTarget } from '@/lib/mapApps/trailTerrain'
import { Compression, PMTiles, SharedPromiseCache, readVarint } from 'pmtiles'

// A ZIP size limit alone does not bound a compressed PMTiles tile or a
// directory's declared entry count. Check both before the decoder allocates.
const MAX_BLOCK_BYTES = 16 * 1024 * 1024
const MAX_DIRECTORY_ENTRIES = 65_536
const tooLarge = 'A tile or directory is too large to open.'
async function decode(data: ArrayBuffer, compression: Compression) {
  if (data.byteLength > MAX_BLOCK_BYTES) throw Error(tooLarge)
  if (compression === Compression.None) return data
  if (compression !== Compression.Gzip) throw Error('Use a map with gzip or uncompressed tiles.')
  const reader = new Blob([data]).stream().pipeThrough(new DecompressionStream('gzip')).getReader()
  const parts: BlobPart[] = []
  let size = 0
  try {
    while (true) {
      const { value, done } = await reader.read()
      if (done) break
      size += value.byteLength
      if (size > MAX_BLOCK_BYTES) throw Error(tooLarge)
      parts.push(value)
    }
    return new Blob(parts).arrayBuffer()
  } finally {
    await reader.cancel().catch(() => {})
  }
}

async function directory(data: ArrayBuffer, compression: Compression) {
  const result = await decode(data, compression)
  const cursor = { buf: new Uint8Array(result), pos: 0 }
  const entries = readVarint(cursor)
  if (
    !Number.isSafeInteger(entries) ||
    entries < 1 ||
    entries > MAX_DIRECTORY_ENTRIES ||
    4 * entries > result.byteLength - cursor.pos
  )
    throw Error('The PMTiles directory is invalid or too large.')
  return result
}

export async function openTiles(file: Blob) {
  const cache = new SharedPromiseCache(32, true, directory)
  const archive = new PMTiles(
    {
      getKey: () => 'map.pmtiles',
      getBytes: async (offset, length, signal) => {
        signal?.throwIfAborted()
        if (length > MAX_BLOCK_BYTES) throw Error(tooLarge)
        if (offset < 0 || length <= 0 || !Number.isSafeInteger(offset + length)) throw Error('Invalid PMTiles range.')
        const data = await file.slice(offset, offset + length).arrayBuffer()
        signal?.throwIfAborted()
        if (data.byteLength !== length && offset !== 0) throw Error('The map file is incomplete.')
        return { data }
      },
    },
    cache,
    decode,
  )
  const { minZoom, maxZoom } = await archive.getHeader()
  return { archive, minZoom, maxZoom }
}

// Overzoomed render tiles can split even a short path into overlapping
// pieces. Read the source tile at the click or search centre from the same
// bounded local archive. A parent can contain a longer path in one piece.
export async function originalTrailLines(
  tiles: Awaited<ReturnType<typeof openTiles>>,
  target: TrailTarget,
  position: [number, number],
  step: number,
  signal: AbortSignal,
) {
  const z = tiles.maxZoom - step
  if (z < tiles.minZoom) return []
  const point = maplibregl.MercatorCoordinate.fromLngLat(position)
  const size = 2 ** z
  const x = Math.floor(point.x * size),
    y = Math.floor(point.y * size)
  if (x < 0 || y < 0 || x >= size || y >= size) return []
  const tile = await tiles.archive.getZxy(z, x, y, signal)
  if (!tile?.data.byteLength || signal.aborted) return []
  const layer = new VectorTile(new Pbf(new Uint8Array(tile.data))).layers[target.layer]
  if (!layer) return []
  const lines: GeoJSON.Feature[] = []
  for (let i = 0; i < layer.length; i++) {
    const feature = layer.feature(i)
    if (feature.id === target.id && feature.type === 2) lines.push(feature.toGeoJSON(x, y, z))
  }
  return lines
}

let sequence = 0

// A private protocol per open map. No URL, style or HTML attribution from
// the archive can reach MapLibre. Only bytes from this Blob are addressable.
export function registerTiles(archive: PMTiles, onTileError: () => void) {
  const scheme = 'pgmini' + ++sequence
  maplibregl.addProtocol(scheme, async ({ url }, { signal }) => {
    const [z, x, y] = url
      .slice(scheme.length + 3)
      .split('/')
      .map(Number)
    try {
      const tile = await archive.getZxy(z, x, y, signal)
      return { data: tile?.data ?? new ArrayBuffer(0) }
    } catch (error) {
      if (!signal.aborted) onTileError()
      throw error
    }
  })
  return { template: scheme + '://{z}/{x}/{y}', unregister: () => maplibregl.removeProtocol(scheme) }
}

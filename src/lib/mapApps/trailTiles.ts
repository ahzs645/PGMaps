import { VectorTile } from '@mapbox/vector-tile'
import Pbf from 'pbf'
import { trailTrace, type TrailTarget } from './trailTerrain'
import { Compression, PMTiles, SharedPromiseCache, readVarint } from 'pmtiles'

// A ZIP size limit alone does not bound a compressed PMTiles tile or a
// directory's declared entry count. Check both before the decoder allocates.
const MAX_BLOCK_BYTES = 16 * 1024 * 1024
const MAX_DIRECTORY_ENTRIES = 65_536
const tooLarge = 'A tile or directory is too large to open.'
type Decoder = (data: ArrayBuffer, compression: Compression) => Promise<ArrayBuffer>
export async function openTrailTiles(read: (offset: number, length: number) => Promise<ArrayBuffer>, decode: Decoder) {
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

  const cache = new SharedPromiseCache(32, true, directory)
  const archive = new PMTiles(
    {
      getKey: () => 'map.pmtiles',
      getBytes: async (offset, length, signal) => {
        if (signal?.aborted) throw Error('Cancelled')
        if (length > MAX_BLOCK_BYTES) throw Error(tooLarge)
        if (offset < 0 || length <= 0 || !Number.isSafeInteger(offset + length)) throw Error('Invalid PMTiles range.')
        const data = await read(offset, length)
        if (signal?.aborted) throw Error('Cancelled')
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
  tiles: Awaited<ReturnType<typeof openTrailTiles>>,
  target: TrailTarget,
  position: [number, number],
  step: number,
  signal: AbortSignal,
) {
  const z = tiles.maxZoom - step
  if (z < tiles.minZoom) return []
  const [lon, lat] = position
  if (!Number.isFinite(lon) || !Number.isFinite(lat) || Math.abs(lat) > 85.05113) return []
  const size = 2 ** z
  const x = Math.floor((lon / 360 + 0.5) * size),
    y = Math.floor(((1 - Math.asinh(Math.tan((lat * Math.PI) / 180)) / Math.PI) * size) / 2)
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

export type TrailTiles = Awaited<ReturnType<typeof openTrailTiles>>

// Read only on selection. If a clipped line is too short try a parent
// rather than stretching a fragment across the whole elevation chart.
export async function readTrailTrace(
  tiles: TrailTiles,
  target: TrailTarget,
  position: [number, number],
  signal: AbortSignal,
) {
  for (let step = 0; step < 5 && !signal.aborted && step <= tiles.maxZoom - tiles.minZoom; step++) {
    const trace = trailTrace(target, await originalTrailLines(tiles, target, position, step, signal))
    if (trace) return trace
  }
}

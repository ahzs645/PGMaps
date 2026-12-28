import * as maplibregl from 'maplibre-gl'
import { Compression, type PMTiles } from 'pmtiles'
import { openTrailTiles } from '@/lib/mapApps/trailTiles'
export { originalTrailLines } from '@/lib/mapApps/trailTiles'

// A ZIP size limit alone does not bound a compressed PMTiles tile or a
// directory's declared entry count. Check both before the decoder allocates.
const MAX_BLOCK_BYTES = 16 * 1024 * 1024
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

export function openTiles(file: Blob) {
  return openTrailTiles((offset, length) => file.slice(offset, offset + length).arrayBuffer(), decode)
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

import { replayUrl } from '../replays'
import { fetchBytes } from '@/lib/fetchJson'

const PATH = replayUrl('ivt-pacific-20241119.bin.gz')
const FRAMES = 24
const CELLS = 121 * 69

/** PGMaps IVT magnitude, in kg m⁻¹ s⁻¹. The 24 planes follow the GFS
 * Pacific replay, +3 through +72 h, north-west node first. See
 * scripts/weather-studio/pacific-ivt.py for the pressure integration. */
export function decodeTransport(bytes: Uint8Array): Float32Array[] {
  if (bytes.byteLength !== 2 * FRAMES * CELLS) throw new Error('The Pacific IVT archive is incomplete or invalid.')
  const source = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength)
  return Array.from({ length: FRAMES }, (_, frame) => {
    const values = new Float32Array(CELLS)
    for (let i = 0; i < CELLS; i++) {
      const value = source.getUint16(2 * (frame * CELLS + i), true)
      values[i] = value === 65535 ? NaN : value
    }
    return values
  })
}

export async function loadTransport(signal?: AbortSignal): Promise<Float32Array[]> {
  signal?.throwIfAborted()
  const { bytes } = await fetchBytes(PATH, signal)
  signal?.throwIfAborted()
  // Some static hosts already expand .gz responses via Content-Encoding.
  if (bytes[0] !== 31 || bytes[1] !== 139) return decodeTransport(bytes)
  if (typeof DecompressionStream === 'undefined') throw new Error('The IVT replay needs gzip support.')
  const stream = new Blob([bytes as BlobPart]).stream().pipeThrough(new DecompressionStream('gzip'))
  const buffer = await new Response(stream).arrayBuffer()
  signal?.throwIfAborted()
  return decodeTransport(new Uint8Array(buffer))
}

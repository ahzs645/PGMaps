import { afterEach, expect, it, vi } from 'vitest'
import { readFileSync } from 'node:fs'
import { gzipSync, gunzipSync } from 'node:zlib'
import { winterRangeFile } from '../src/maps/useWinterRange'
import { decodeChunks } from '../src/maps/source'
vi.mock('expo-file-system', () => ({ FileMode: { WriteOnly: 'write' } }))
vi.mock('expo-crypto', () => ({}))
afterEach(() => vi.unstubAllGlobals())

async function write(bytes: Uint8Array, signal = new AbortController().signal) {
  const chunks: Buffer[] = []
  const close = vi.fn(),
    create = vi.fn()
  const file = { create, open: () => ({ writeBytesSync: (b: Uint8Array) => chunks.push(Buffer.from(b)), close }) }
  vi.stubGlobal('fetch', async () => new Response(new Uint8Array(bytes)))
  await winterRangeFile(file as unknown as Parameters<typeof winterRangeFile>[0], signal)
  expect(close).toHaveBeenCalledOnce()
  return Buffer.concat(chunks)
}
it('streams an encoded or already uncompressed polygon response to the native file', async () => {
  const text = Buffer.from(JSON.stringify({ type: 'FeatureCollection', features: [] }))
  expect(await write(gzipSync(text))).toEqual(text)
  expect(await write(text)).toEqual(text)
  const controller = new AbortController()
  controller.abort()
  await expect(write(text, controller.signal)).rejects.toThrow('Cancelled')
})
it('limits plain responses to small batches even when the host stripped gzip', async () => {
  const bytes = new Uint8Array(520000)
  const chunks: number[] = []
  await decodeChunks(bytes, new AbortController().signal, (chunk) => chunks.push(chunk.length))
  expect(Math.max(...chunks)).toBeLessThanOrEqual(65536)
  expect(chunks.reduce((sum, size) => sum + size, 0)).toBe(bytes.length)
})
it.skipIf(process.env.PGMAPS_COLLISION_SNAPSHOTS !== '1')(
  'streams the complete BC winter range file unchanged',
  async () => {
    const bytes = readFileSync('../../public/data/boundaries/BCUWR/ungulate_winter_range.geojson.gz')
    const result = await write(bytes)
    expect(result.equals(gunzipSync(bytes))).toBe(true)
  },
  15000,
)

import { expect, it } from 'vitest'
import { TIFF_CHUNK, tiffSource } from '../src/field/tiffSource'

it('serializes and coalesces overlapping strip reads, including a short final page', async () => {
  const calls: number[] = []
  const bytes = new Uint8Array(TIFF_CHUNK + 8).map((_, i) => i % 256)
  let busy = false
  const ctrl = new AbortController()
  const source = tiffSource(
    bytes.length,
    async (offset) => {
      expect(busy).toBe(false)
      calls.push(offset)
      busy = true
      await Promise.resolve()
      busy = false
      return bytes.slice(offset, offset + TIFF_CHUNK)
    },
    ctrl.signal,
  )
  const blocks = await source.fetch([
    { offset: TIFF_CHUNK - 1, length: 3 },
    { offset: TIFF_CHUNK + 1, length: 9 },
    { offset: 32, length: 4 },
  ])
  expect(calls).toEqual([0, TIFF_CHUNK])
  expect(blocks.map((b) => Array.from(new Uint8Array(b)))).toEqual([
    [255, 0, 1],
    [1, 2, 3, 4, 5, 6, 7],
    [32, 33, 34, 35],
  ])
  ctrl.abort()
  await expect(source.fetch([{ offset: 0, length: 2 }])).rejects.toThrow()
  source.close()
})
it('fails before a bad seek, oversized block or incomplete page can be decoded', async () => {
  const source = tiffSource(50, async () => new Uint8Array(4), new AbortController().signal)
  for (const [offset, length] of [
    [-1, 2],
    [0, 17 * 1024 * 1024],
    [0, 50],
  ]) {
    await expect(source.fetch([{ offset, length }])).rejects.toThrow(/GeoTIFF/)
  }
})

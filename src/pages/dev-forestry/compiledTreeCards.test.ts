import { createHash } from 'node:crypto'
import { gzipSync } from 'node:zlib'
import { afterEach, expect, it, vi } from 'vitest'
import { readTreeCards } from './compiledTreeCards'
import { bakeImpostorAtlasInSteps } from './impostorBake'

afterEach(() => vi.unstubAllGlobals())
const source = new Uint8ClampedArray([0, 128, 255, 100])
const packet = new Uint8Array(gzipSync(source))
const sha = createHash('sha256').update(packet).digest('hex')

it('accepts only complete, checksum-verified compressed cards', async () => {
  vi.stubGlobal('fetch', async () => new Response(packet))
  await expect(readTreeCards('file', sha, source.length)).resolves.toEqual(source)
  await expect(readTreeCards('file', 'invalid', source.length)).rejects.toThrow(/checksum/)
  await expect(readTreeCards('file', sha, source.length + 1)).rejects.toThrow(/Incomplete/)
  await expect(readTreeCards('file', sha, source.length - 1)).rejects.toThrow()
})

it('publishes the two planes atomically and skips per-drawing work on a hit', async () => {
  const pause = vi.fn(async () => {})
  const load = vi.fn(async (n: number) => {
    const bytes = new Uint8ClampedArray(n)
    bytes[0] = 42
    bytes[n / 2] = 191
    return bytes
  })
  const first = bakeImpostorAtlasInSteps(pause, undefined, load)
  const second = bakeImpostorAtlasInSteps(pause, undefined, load)
  expect(second).toBe(first)
  const atlas = await first
  expect(atlas.image!.data[0]).toBe(42)
  expect(atlas.surface!.data[0]).toBe(191)
  expect(load).toHaveBeenCalledTimes(1)
  expect(pause).not.toHaveBeenCalled()
})

import { replayPath } from '../testing/replayPath'
import { replayUrl } from '../replays'
import { readFileSync } from 'node:fs'
import { gunzipSync } from 'node:zlib'
import { afterEach, expect, it, vi } from 'vitest'
import { decodeTransport, loadTransport } from './transport'

const path = 'ivt-pacific-20241119.bin.gz'
const cells = 121 * 69
const length = 2 * cells * 24

afterEach(() => vi.unstubAllGlobals())

it('decodes row-major little-endian samples and distinguishes calm transport from missing data', () => {
  // Exercise an unaligned view with an unrelated prefix and suffix.
  const payload = new Uint8Array(length + 2).subarray(1, length + 1)
  payload.set([0x34, 0x12, 0xff, 0xff], 2 * (cells - 2))
  payload.set([0xfe, 0xff], 2 * cells)
  const planes = decodeTransport(payload)
  expect(planes).toHaveLength(24)
  expect(planes.every((p) => p.length === cells)).toBe(true)
  expect(planes[0][0]).toBe(0)
  expect(planes[0][cells - 2]).toBe(0x1234)
  expect(planes[0][cells - 1]).toBeNaN()
  expect(planes[1][0]).toBe(65534)
  expect(() => decodeTransport(payload.subarray(0, length - 1))).toThrow(/incomplete/)
  expect(() => decodeTransport(new Uint8Array(length + 2))).toThrow(/invalid/)
})

it('matches independent GFS moisture-flux quadrature on the 19–22 November Pacific replay', async () => {
  const file = readFileSync(replayPath(path))
  const fetcher = vi.fn(async () => new Response(Uint8Array.from(file)))
  vi.stubGlobal('fetch', fetcher)
  const signal = new AbortController().signal
  const frames = await loadTransport(signal)
  expect(fetcher).toHaveBeenCalledWith(replayUrl(path), { signal })
  expect(frames.every((plane) => plane.every(Number.isFinite))).toBe(true)
  // Independent reference from the native GFS messages, assigning
  // integration weights to levels by adjacent pressure midpoints.
  expect(frames.map((plane) => Math.max(...plane))).toEqual([
    1285, 1323, 1281, 1320, 1239, 1169, 1132, 1054, 981, 1020, 1020, 991, 999, 828, 806, 888, 824, 858, 975, 943, 943,
    1015, 1028, 1007,
  ])
  // Surface pressure 660.7395 hPa at 38° N 107.5° W excludes 700–1000.
  expect(frames[7][60 * 121 + 105]).toBe(18)
  expect(frames[23][0]).toBe(42)
  expect(frames[23][cells - 1]).toBe(65)
  // A static file host may already have decompressed the archive.
  fetcher.mockResolvedValueOnce(new Response(Uint8Array.from(gunzipSync(file))))
  const unpacked = await loadTransport()
  expect(unpacked[23]).toEqual(frames[23])
})

it('propagates cancellation and rejects failed or HTML archive responses', async () => {
  const fake = vi.fn(async () => new Response('<html>Not found</html>'))
  vi.stubGlobal('fetch', fake)
  const controller = new AbortController()
  controller.abort()
  await expect(loadTransport(controller.signal)).rejects.toMatchObject({ name: 'AbortError' })
  expect(fake).not.toHaveBeenCalled()
  await expect(loadTransport()).rejects.toThrow(/invalid/)
  fake.mockResolvedValueOnce(new Response(null, { status: 503 }))
  await expect(loadTransport()).rejects.toThrow(/503/)
})

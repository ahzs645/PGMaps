import { replayPath } from '../testing/replayPath'
import { replayUrl } from '../replays'
import { createHash } from 'node:crypto'
import { readFileSync } from 'node:fs'
import { gzipSync } from 'node:zlib'
import { afterEach, expect, it, vi } from 'vitest'
import manifest from './fraser.json'
import { RADAR_OFFSET, RADAR_SCALE } from './types'

const demUrl = replayUrl('fraser-dem.bin')

const archive = readFileSync(replayPath('fraser.bin'))
const dem = readFileSync(replayPath('fraser-dem.bin'))

afterEach(() => {
  vi.unstubAllGlobals()
  vi.resetModules()
})

it('shares one successful load and retries after failed downloads or short radar volumes', async () => {
  const fetch = vi
    .fn()
    .mockResolvedValueOnce(new Response(null, { status: 503 }))
    .mockResolvedValueOnce(new Response(Uint8Array.from(gzipSync(Buffer.alloc(32)))))
    .mockResolvedValueOnce(new Response(Uint8Array.from(archive)))
  vi.stubGlobal('fetch', (url: string) =>
    url === demUrl ? Promise.resolve(new Response(null, { status: 404 })) : fetch(),
  )
  const { loadFraserFrames } = await import('./fraser')
  await expect(loadFraserFrames()).rejects.toThrow(/Unable to load/)
  await expect(loadFraserFrames()).rejects.toThrow(/Incomplete/)
  const [first, other] = await Promise.all([loadFraserFrames(), loadFraserFrames()])
  expect(other).toBe(first)
  expect(await loadFraserFrames()).toBe(first)
  expect(fetch).toHaveBeenCalledTimes(3)
  expect(first.every((frame) => frame.terrain === undefined)).toBe(true)
})

it('shares one north-first ETOPO grid across all scans and renders sea level above the bathymetry', async () => {
  const request = vi.fn(async (url: string) => new Response(Uint8Array.from(url === demUrl ? dem : archive)))
  vi.stubGlobal('fetch', request)
  const { loadFraserFrames } = await import('./fraser')
  const frames = await loadFraserFrames()
  expect(request).toHaveBeenCalledTimes(2)
  const grid = frames[0].terrain!
  expect(frames.every((frame) => frame.terrain === grid)).toBe(true)
  expect([grid.width, grid.height]).toEqual([512, 306])
  expect(grid.metres).toHaveLength(512 * 306)
  const at = (x: number, y: number) => grid.metres[x + y * grid.width]
  expect(at(372, 226)).toBe(3196) // Mount Baker
  expect(at(270, 171)).toBe(63) // Abbotsford
  expect(at(30, 131)).toBe(0) // Strait of Georgia, source elevation −340 m
})

it('preserves the six complete NOAA analysis times, native ASL heights, geographic orientation and masks', async () => {
  vi.stubGlobal(
    'fetch',
    async (url: string) => new Response(Uint8Array.from(url === demUrl ? gzipSync(Buffer.alloc(4)) : archive)),
  )
  const { fraserReplay, loadFraserFrames } = await import('./fraser')
  const frames = await loadFraserFrames()
  expect(fraserReplay).toMatchObject({ kind: 'replay', site: 'MRMS', title: 'Fraser Valley, BC' })
  expect(frames.map((v) => v.time)).toEqual(fraserReplay.times)
  expect(fraserReplay.times.map((t) => t.slice(11, 19))).toEqual([
    '15:00:49',
    '15:20:34',
    '15:40:35',
    '16:00:50',
    '16:20:33',
    '16:38:36',
  ])
  const digest = createHash('sha256')
  for (const frame of frames) {
    expect(frame).toMatchObject({
      site: 'MRMS',
      datum: 'asl',
      bounds: [-123.68, 48.38, -121.12, 49.91],
      width: 256,
      height: 153,
      depth: 47,
      bottomKm: 0.375,
      topKm: 12.125,
    })
    expect(frame.velocity).toBeUndefined()
    expect(frame.radar).toBeUndefined()
    expect(frame.terrain).toBeUndefined()
    const { data, width, height, depth, sourceLevelsKm: levels } = frame
    const size = width * height
    expect(data.length).toBe(size * depth)
    expect(levels).toHaveLength(depth)
    expect(Array.from(new Set(levels))).toEqual(manifest.levelsKm)
    const slice = (z: number) => data.subarray(z * size, (z + 1) * size)
    for (let z = 0; z < depth; z++) {
      const source = levels![z]
      const native = (source - 0.5) * 4
      if (z === native) digest.update(slice(z))
      else expect(Buffer.compare(slice(z), slice(native))).toBe(0)
    }
    expect(levels!.slice(10, 14)).toEqual([3, 3, 3.5, 3.5])
    expect(levels!.slice(34, 39)).toEqual([9, 9, 9, 10, 10])
  }
  // A north-first GRIB2 sample at Abbotsford (-122.305, 49.055), independently
  // checked against GDAL. The lowest level has no coverage. 12 km is missing.
  const at = (z: number) => frames.map(({ data, width, height }) => data[137 + width * (67 + z * height)])
  expect(at(0)).toEqual(Array(6).fill(0))
  expect(at(46)).toEqual(Array(6).fill(1))
  expect(at(8).map((value) => (value - RADAR_OFFSET) / RADAR_SCALE)).toEqual([34, 29, 33.5, 35.5, 31, 29])
  // All 6,110,208 native samples including both sentinel values before expansion.
  expect(digest.digest('hex')).toBe('92460ec2de1db4e260ccaef525424bcf92277b506c22d36a7be9fd0bbb83e61b')
})

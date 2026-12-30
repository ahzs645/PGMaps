import { replayPath } from '../testing/replayPath'
import { replayUrl } from '../replays'
import { readFileSync } from 'node:fs'
import { gzipSync } from 'node:zlib'
import { afterEach, expect, it, vi } from 'vitest'
import dem from './milton-dem.json'
import { withRelief } from './relief'
import { loadRadarFrames, miltonRadarReplay } from './replay'
import type { RadarVolume } from './types'

const cloudUrl = replayUrl('milton-clouds.bin')
const demUrl = replayUrl('milton-dem.bin')
const radarUrl = replayUrl('milton-radar.bin')

afterEach(() => {
  vi.unstubAllGlobals()
})

it('shares north-first terrain across all paired KTBW scans and raises the sea floor to zero', async () => {
  const request = vi.fn(async (url: string) => {
    const file = (name: string) => new Response(Uint8Array.from(readFileSync(replayPath(name))))
    if (url === demUrl) return file('milton-dem.bin')
    if (url === radarUrl) return file('milton-radar.bin')
    if (url === cloudUrl) return file('milton-clouds.bin')
    return new Response(null, { status: 404 }) // Optional wind profile
  })
  vi.stubGlobal('fetch', request)
  const frames = await loadRadarFrames(miltonRadarReplay)
  const grid = frames[0].terrain!
  expect(frames).toHaveLength(3)
  expect(frames.every((v) => v.terrain === grid && v.companion?.site === 'GOES-16' && v.velocity)).toBe(true)
  expect((await loadRadarFrames(miltonRadarReplay))[1].terrain).toBe(grid)
  expect(request.mock.calls.filter(([url]) => url === demUrl)).toHaveLength(1)
  expect([grid.width, grid.height]).toEqual([570, 468])
  expect(grid.metres).toHaveLength(570 * 468)
  const at = (x: number, y: number) => grid.metres[x + grid.width * y]
  expect(at(481, 111)).toBe(104)
  expect(at(379, 146)).toBe(11) // KTBW terrain, separate from its 36 m antenna
  expect(at(364, 93)).toBe(5) // Tampa
  expect(at(346, 148)).toBe(0) // Tampa Bay −6 m
  expect(at(140, 167)).toBe(0) // Gulf −43 m
})

const scans: RadarVolume[] = [
  {
    site: 'KTBW',
    time: miltonRadarReplay.times[0],
    bounds: dem.bounds as RadarVolume['bounds'],
    width: 1,
    height: 1,
    depth: 1,
    bottomKm: 0,
    topKm: 1,
    data: new Uint8Array([84]),
  },
]

it('keeps the source scans if elevations or geographic extents disagree with the archive', async () => {
  const grid = { ...dem, width: 2, height: 1, rangeMetres: [0, 10] }
  const packed = Uint8Array.from(gzipSync(Uint8Array.of(0, 0, 10, 0)))
  vi.stubGlobal('fetch', async () => new Response(packed))
  const load = (metadata: typeof grid) => withRelief(Promise.resolve(scans), demUrl, metadata)
  expect(await load({ ...grid, rangeMetres: [0, 5] })).toBe(scans)
  expect(await load({ ...grid, bounds: [-84, 26, -81, 29] })).toBe(scans)
  expect((await load(grid))[0].terrain?.metres).toEqual(new Float32Array([0, 10]))
  expect(scans[0].terrain).toBeUndefined()
})

it.each(['file', 'recent'] as const)('leaves a %s KTBW scan untouched without any archive downloads', async (kind) => {
  const request = vi.fn()
  vi.stubGlobal('fetch', request)
  const selection = { ...miltonRadarReplay, kind, times: [scans[0].time], volumes: scans }
  expect(await loadRadarFrames(selection)).toBe(scans)
  expect(request).not.toHaveBeenCalled()
})

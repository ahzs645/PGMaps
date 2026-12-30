import { readFile } from 'node:fs/promises'
import { gzipSync, gunzipSync } from 'node:zlib'
import { expect, it, vi } from 'vitest'
import {
  CLOUD_REPLAY_TIMES,
  CLOUD_REPLAY_TIME,
  CLOUD_REPLAY_BOUNDS,
  MILTON_CLOUD_TIME,
  MILTON_CLOUD_TIMES,
  MILTON_CLOUD_BOUNDS,
  decodeCloudReplay,
  loadCloudReplay,
  loadCloudReplaySeries,
} from './cloudReplay'

const pacific = () => readFile(new URL('./pacific-clouds.bin', import.meta.url))
const milton = () => readFile(new URL('./milton-clouds.bin', import.meta.url))
const pacificProfile = () =>
  readFile(new URL('../../../../public/weather-studio/pacific-wind-profile.json.gz', import.meta.url))
const miltonProfile = () =>
  readFile(new URL('../../../../public/weather-studio/milton-wind-profile.json.gz', import.meta.url))

it('keeps six Pacific and three Milton GOES scans separate, with exact masked samples and one request per archive', async () => {
  const request = vi
    .spyOn(globalThis, 'fetch')
    .mockResolvedValueOnce(new Response(new Uint8Array(await pacific())))
    .mockResolvedValueOnce(new Response(new Uint8Array(await pacificProfile())))
    .mockResolvedValueOnce(new Response(new Uint8Array(await milton())))
    .mockResolvedValueOnce(new Response(new Uint8Array(await miltonProfile())))
  try {
    expect(CLOUD_REPLAY_TIME).toBe(Date.UTC(2024, 10, 20))
    expect(MILTON_CLOUD_TIME).toBe(Date.UTC(2024, 9, 9, 19, 10))
    expect(CLOUD_REPLAY_TIMES).toEqual(Array.from({ length: 6 }, (_, i) => CLOUD_REPLAY_TIME + i * 600_000))
    expect(MILTON_CLOUD_TIMES).toEqual(Array.from({ length: 3 }, (_, i) => MILTON_CLOUD_TIME + i * 600_000))
    const west = await Promise.all(CLOUD_REPLAY_TIMES.map((time) => loadCloudReplay(time)))
    expect(request).toHaveBeenCalledTimes(2)
    expect(request.mock.calls[1][0]).toMatch(/\/pacific-wind-profile\.json\.gz$/)
    const east = await Promise.all(MILTON_CLOUD_TIMES.map((time) => loadCloudReplay(time)))
    expect((await loadCloudReplaySeries(CLOUD_REPLAY_TIME))[2]).toBe(west[2])
    expect((await loadCloudReplaySeries(MILTON_CLOUD_TIME))[1]).toBe(east[1])
    expect(west[0]).toMatchObject({ site: 'GOES-18', bounds: CLOUD_REPLAY_BOUNDS, startTime: '2024-11-20T00:00:21.6Z' })
    expect(east[0]).toMatchObject({ site: 'GOES-16', bounds: MILTON_CLOUD_BOUNDS, startTime: '2024-10-09T19:10:20.6Z' })
    expect(west.map((grid) => grid.heights.filter(Number.isFinite).length)).toEqual([
      54421, 54518, 54429, 54252, 54090, 54111,
    ])
    expect(east.map((grid) => grid.heights.filter(Number.isFinite).length)).toEqual([26434, 26446, 26470])
    expect(west[0].heights[208]).toBeNaN()
    expect(west[2].heights[976]).toBe(13178.6962890625)
    expect(west[0].upperWind?.time).toBe(CLOUD_REPLAY_TIME)
    expect(west.every((frame) => frame.upperWind === west[0].upperWind)).toBe(true)
    expect(west[5].upperWind?.time).toBe(west[5].surfaceFlow?.time)
    expect(east[0].heights[53]).toBeNaN()
    expect(east[1].heights[10698]).toBe(16988.859375)
    expect(east[0].upperWind?.time).toBe(Date.UTC(2024, 9, 9, 19))
    expect(east.every((frame) => frame.upperWind === east[0].upperWind)).toBe(true)
    expect(east[2].upperWind?.time).toBe(east[2].surfaceFlow?.time)
    await expect(loadCloudReplay(CLOUD_REPLAY_TIME + 60_000)).rejects.toThrow(/No archived/)
    expect(request).toHaveBeenCalledTimes(4)
    expect(request.mock.calls[3][0]).toMatch(/\/milton-wind-profile\.json\.gz$/)
  } finally {
    request.mockRestore()
  }
})

it('retries unavailable or mismatched profiles on reopen while preserving successful GOES scans', async () => {
  vi.resetModules()
  const replay = await import('./cloudReplay')
  const request = vi
    .spyOn(globalThis, 'fetch')
    .mockResolvedValueOnce(new Response(new Uint8Array(await pacific())))
    .mockResolvedValueOnce(new Response(null, { status: 503 }))
    .mockResolvedValueOnce(new Response(new Uint8Array(await milton())))
    .mockResolvedValueOnce(new Response(new Uint8Array(await pacificProfile())))
    .mockResolvedValueOnce(new Response(new Uint8Array(await pacificProfile())))
    .mockResolvedValueOnce(new Response(new Uint8Array(await miltonProfile())))
  try {
    const west = await replay.loadCloudReplay(CLOUD_REPLAY_TIME)
    const east = await replay.loadCloudReplay(MILTON_CLOUD_TIME)
    expect(west.surfaceFlow?.time).toBe(CLOUD_REPLAY_TIME)
    expect(east.surfaceFlow?.time).toBe(Date.UTC(2024, 9, 9, 19))
    for (const grid of [west, east]) {
      expect(grid.heights.some(Number.isFinite)).toBe(true)
      expect(grid.upperWind).toBeNull()
    }
    const [first, second] = await Promise.all(
      CLOUD_REPLAY_TIMES.slice(0, 2).map((time) => replay.loadCloudReplay(time)),
    )
    expect(first.heights).toBe(west.heights)
    expect(first.upperWind?.time).toBe(CLOUD_REPLAY_TIME)
    expect(second.upperWind).toBe(first.upperWind)
    const reopened = await replay.loadCloudReplay(MILTON_CLOUD_TIME)
    expect(reopened.heights).toBe(east.heights)
    expect(reopened.upperWind?.time).toBe(Date.UTC(2024, 9, 9, 19))
    expect(await replay.loadCloudReplay(MILTON_CLOUD_TIME)).toBe(reopened)
    expect(request).toHaveBeenCalledTimes(6)
  } finally {
    request.mockRestore()
  }
})

it('rejects a clipped or changed retrieval mask and unreadable cloud archives', async () => {
  const data = gunzipSync(await pacific())
  data.writeFloatLE(200, 208 * 4)
  await expect(decodeCloudReplay(new Response(new Uint8Array(gzipSync(data))))).rejects.toThrow(/coverage mask/)
  await expect(decodeCloudReplay(new Response(new Uint8Array(gzipSync(data.subarray(4)))))).rejects.toThrow(
    /Invalid GOES/,
  )
  await expect(decodeCloudReplay(new Response(null, { status: 503 }))).rejects.toThrow(/Unable to load/)
})

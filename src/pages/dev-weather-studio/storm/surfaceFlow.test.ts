import { expect, it } from 'vitest'
import type { RadarVolume } from '../radar-volume/types'
import radar from '../radar-volume/el-reno.json'
import pacific from '../imagery/pacific-clouds.json'
import milton from '../imagery/milton-clouds.json'
import { HOUR } from '../time'
import { decodeSurfaceFlow, surfaceAt, withSurfaceFlow } from './surfaceFlow'

type Scan = Pick<RadarVolume, 'time' | 'bounds' | 'site'>

it('matches each El Reno scan to the nearest hourly RTMA analysis, including midnight', async () => {
  const scans = radar.frames.map(
    ({ time }): Scan => ({ site: radar.site, bounds: radar.grid.bounds as Scan['bounds'], time }),
  )
  const frames = await withSurfaceFlow('el-reno', Promise.resolve(scans))
  const midnight = Date.UTC(2013, 5, 1)
  expect(frames).toHaveLength(9)
  for (const { surfaceFlow: wind, time } of frames) {
    const prev = Date.parse(time) < midnight - HOUR / 2
    expect(wind?.time).toBe(prev ? midnight - HOUR : midnight)
    expect(wind?.u[0]).toBeCloseTo(prev ? 0.15 : -3.24)
    expect(wind?.v.at(-1)).toBeCloseTo(prev ? 7.02 : 8.49)
    expect(wind?.gust).toBeUndefined()
    expect(wind?.issuedAt).toBeUndefined()
  }
  expect(frames[1].surfaceFlow).toBe(frames[0].surfaceFlow)
  expect(frames.at(-1)?.surfaceFlow).not.toBe(frames[0].surfaceFlow)
})

it('uses its own 10 m wind grid and surface gust for each GOES replay, without re-dating the model', async () => {
  for (const [key, caseData, valid, firstGust] of [
    ['pacific', pacific, Date.UTC(2024, 10, 20), 40.38],
    ['milton', milton, Date.UTC(2024, 9, 9, 19), 10.46],
  ] as const) {
    const frames = await withSurfaceFlow(
      key,
      Promise.resolve(
        caseData.frames.map(({ time, bounds, site }): Scan => ({ time, bounds: bounds as Scan['bounds'], site })),
      ),
    )
    for (const frame of frames) {
      const wind = frame.surfaceFlow
      expect(wind?.time).toBe(valid)
      expect(wind?.issuedAt).toBeLessThan(valid)
      expect(wind?.gust?.[0]).toBeCloseTo(firstGust)
      expect(wind).toBe(frames[0].surfaceFlow)
    }
    const start = frames[0]
    const grid = [start.surfaceFlow!]
    for (const stamp of [valid - 1, valid + HOUR])
      expect(surfaceAt(key, grid, { ...start, time: new Date(stamp).toISOString() })).toBeUndefined()
    expect(surfaceAt(key, grid, { ...start, site: 'KTLX' })).toBeUndefined()
    expect(surfaceAt(key, grid, { ...start, bounds: [-160, 0, -90, 60] })).toBeUndefined()
  }
})

it('preserves missing component samples and rejects short grids and inconsistent times', () => {
  const frame = { time: '2024-01-01T00:00:00Z', u: [1, null, 2, 3], v: [4, 5, 6, 7], gust: [-1, 2, 3, 4] }
  const archive = {
    provider: 'Example',
    sourceUrl: 'https://example.com/',
    grid: { west: -1, south: -1, east: 1, north: 1, width: 2, height: 2 },
    frames: [frame],
  }
  const [wind] = decodeSurfaceFlow(archive)
  expect(wind.u[1]).toBeNaN()
  expect(wind.gust?.[0]).toBeNaN()
  expect(() => decodeSurfaceFlow({ ...archive, issuedAt: '2024-01-01T01:00:00Z' })).toThrow(/Wind grid/)
  expect(() => decodeSurfaceFlow({ ...archive, frames: [{ ...frame, u: [0, 1] }] })).toThrow(/Wind grid/)
  expect(() => decodeSurfaceFlow({ ...archive, frames: [{ ...frame, u: [null, null, null, null] }] })).toThrow(
    /Wind grid/,
  )
})

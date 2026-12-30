import { afterEach, expect, it, vi } from 'vitest'
import type { SatelliteGrid, SatelliteRequest } from '../imagery/satelliteGrid'
import { stationGrid } from './grid'
import { companionRequest, loadCompanion, pairCompanion } from './liveTops'
import type { RadarVolume } from './types'

// Actual RVOL location, first and last reflectivity radials, and matching
// NOAA key from the Seattle station download on 29 December 2026.
const radar = { longitude: -122.49569702148438, latitude: 48.194610595703125 }
const scan: RadarVolume = {
  ...stationGrid(radar),
  site: 'KATX',
  radar,
  time: '2026-12-29T19:07:41.921Z',
  endTime: '2026-12-29T19:16:17.087Z',
  antennaMetres: 195,
  sourceUrl: 'https://unidata-nexrad-level2.s3.amazonaws.com/2026/12/29/KATX/KATX20261229_190741_V06',
  data: new Uint8Array(0), // No reflectivity gates are needed to attach or reject a companion.
}
const key = 'ABI-L2-ACHAF/2026/363/19/OR_ABI-L2-ACHAF-M6_G18_s20263631900218_e20263631909526_c20263631911206.nc'
const grid: SatelliteGrid = {
  site: 'GOES-18',
  source: 'goes',
  sourceUrl: 'https://noaa-goes18.s3.amazonaws.com/' + key,
  time: '2026-12-29T19:00:00.000Z',
  startTime: '2026-12-29T19:00:21.8Z',
  endTime: '2026-12-29T19:09:52.6Z',
  bounds: scan.bounds,
  width: scan.width,
  height: scan.height,
  heights: new Float32Array(scan.width * scan.height).fill(NaN),
}
// h5py + PROJ reprojection of native HT at three of the radar columns.
grid.heights[0] = 8115.36669921875
grid.heights[15576] = 7188.76806640625
grid.heights[30800] = 7078.2841796875

afterEach(() => {
  vi.unstubAllGlobals()
})

it('matches the operational satellite at the station and first radial time', () => {
  expect(companionRequest(scan)).toEqual({
    source: 'goes',
    site: 'GOES-18',
    bounds: scan.bounds,
    time: Date.parse(grid.time),
  })
  const miami = { latitude: 25.611083984375, longitude: -80.41266632080078 }
  const east = {
    ...scan,
    ...stationGrid(miami),
    radar: miami,
    antennaMetres: 33,
    site: 'KAMX',
    time: '2026-12-29T19:04:16.275Z',
    endTime: '2026-12-29T19:12:32.760Z',
    sourceUrl: 'https://unidata-nexrad-level2.s3.amazonaws.com/2026/12/29/KAMX/KAMX20261229_190416_V06',
  }
  expect(companionRequest(east)?.site).toBe('GOES-19')
  const tampa = { latitude: 27.70549964904785, longitude: -82.40177917480469 }
  expect(
    companionRequest({
      ...scan,
      ...stationGrid(tampa),
      radar: tampa,
      antennaMetres: 36,
      site: 'KTBW',
      time: '2024-10-09T19:15:36.692Z',
      endTime: '2024-10-09T19:22:47.481Z',
      sourceUrl: 'https://unidata-nexrad-level2.s3.amazonaws.com/2024/10/09/KTBW/KTBW20241009_191536_V06',
    })?.site,
  ).toBe('GOES-16')
  const paired = pairCompanion(scan, grid)
  expect(paired.companion).toMatchObject({ site: 'GOES-18', startTime: grid.startTime, endTime: grid.endTime })
  expect(paired.time).toBe(scan.time)
  expect(paired.endTime).toBe(scan.endTime)
  expect(paired.data).toBe(scan.data)
  expect(scan.companion).toBeUndefined()
  expect(paired.companion!.heights[15576]).toBeCloseTo(7.188768)
  expect(paired.companion!.heights[30975]).toBeNaN()
})

it('does not request any GOES resource for local files, unknown antenna height or mismatched station keys', async () => {
  const fetcher = vi.fn()
  vi.stubGlobal('fetch', fetcher)
  for (const change of [
    { sourceUrl: undefined },
    { antennaMetres: undefined },
    { antennaMetres: NaN },
    { antennaMetres: 65535 },
    { site: 'KTLX' },
    { site: 'PGUA' },
    { radar: undefined },
    { time: '2026-12-29T19:07:42.000Z' },
    { width: 144 },
    { sourceUrl: scan.sourceUrl!.replace('unidata-nexrad-level2', 'other') },
  ]) {
    await expect(loadCompanion({ ...scan, ...change })).rejects.toThrow(/station scan/)
  }
  expect(fetcher).not.toHaveBeenCalled()
})

it('rejects an interscan gap before downloading NetCDF and rechecks actual scan metadata after decoding', async () => {
  const fetcher = vi.fn(async (_url: string) => new Response('<Key>' + key + '</Key>'))
  vi.stubGlobal('fetch', fetcher)
  const gap = {
    ...scan,
    time: '2026-12-29T19:09:52.601Z',
    sourceUrl: scan.sourceUrl!.replace('190741', '190952'),
  }
  await expect(loadCompanion(gap)).rejects.toThrow(/acquisition window/)
  expect(fetcher.mock.calls.every(([url]) => url.includes('list-type'))).toBe(true)
  expect(() => pairCompanion(gap, grid)).toThrow(/acquisition window/)
  expect(() => pairCompanion(scan, { ...grid, endTime: '2026-12-29T19:09:53Z' })).toThrow(/acquisition time/)
  expect(() => pairCompanion(scan, { ...grid, site: 'GOES-19' })).toThrow(/platform/)
  expect(() => pairCompanion(scan, { ...grid, sourceUrl: grid.sourceUrl.replace('ACHAF', 'ACHTF') })).toThrow()
  expect(() => pairCompanion(scan, { ...grid, bounds: [-124, 47, -121, 50] })).toThrow(/footprint/)
  for (const value of [NaN, 125, 19_000]) {
    expect(() => pairCompanion(scan, { ...grid, heights: grid.heights.slice().fill(value) })).toThrow(/No good-quality/)
  }
})

it('targets radar centres in a one-shot worker and terminates it immediately on cancellation', async () => {
  vi.stubGlobal(
    'fetch',
    async (url: string) => new Response(url.includes('list-type') ? '<Key>' + key + '</Key>' : new Uint8Array([0])),
  )
  const controller = new AbortController()
  const terminate = vi.fn()
  const postMessage = vi.fn((_request: SatelliteRequest) => controller.abort())
  vi.stubGlobal(
    'Worker',
    class {
      postMessage = postMessage
      terminate = terminate
    },
  )
  await expect(loadCompanion(scan, controller.signal)).rejects.toMatchObject({ name: 'AbortError' })
  expect(postMessage.mock.calls[0][0]).toMatchObject({
    bounds: scan.bounds,
    target: { width: 176, height: 176 },
    sourceUrl: grid.sourceUrl,
  })
  expect(terminate).toHaveBeenCalledOnce()
})

import { replayPath } from '../testing/replayPath'
import { replayUrl } from '../replays'
import { readFileSync } from 'node:fs'
import { gunzipSync } from 'node:zlib'
import { expect, it, vi } from 'vitest'
import { retainForecastGrids } from './cache'
import { decodeInterior } from './interior'
import { loadForecast } from './load'
import {
  FORECAST_FIELDS,
  INTERIOR_BOUNDS,
  INTERIOR_LEVELS,
  INTERIOR_TIMES,
  REPLAY_BOUNDS,
  isReplayModel,
  supportedWindLevels,
  supportsField,
} from './types'

const path = 'hrdps-interior.bin.gz'
const archive = readFileSync(replayPath(path))
const selected = 'hrdps_replay'
const surfaceAndAloft = ['surface', 850, 700, 500, 300]
const fields = ['temperature', 'humidity', 'pressure', 'wind']

it('offers only the available map fields and heights even before the file arrives', () => {
  expect(isReplayModel(selected)).toBe(true)
  expect(isReplayModel('hrdps_native')).toBe(false)
  expect(supportedWindLevels(null, selected)).toEqual(surfaceAndAloft)
  expect(FORECAST_FIELDS.filter((field) => supportsField(null, field, selected))).toEqual(fields)
})

it('reads and releases the local case without calling the live mirror', { timeout: 30000 }, async () => {
  const request = vi.fn(async () => new Response(Uint8Array.from(archive)))
  vi.stubGlobal('fetch', request)
  let close = retainForecastGrids()
  try {
    const controller = new AbortController()
    const pending = loadForecast(selected, REPLAY_BOUNDS, controller.signal)
    controller.abort()
    await expect(pending).rejects.toMatchObject({ name: 'AbortError' })
    expect(request).not.toHaveBeenCalled()
    const run = await loadForecast(selected, REPLAY_BOUNDS)
    expect(run.model).toBe(selected)
    expect(run.grid).toEqual({ ...INTERIOR_BOUNDS, width: 121, height: 97 })
    expect(run.times).toEqual(INTERIOR_TIMES)
    expect(run.times).toEqual([3, 6, 9].map((h) => Date.UTC(2026, 11, 29, h)))
    expect(run.currentIndex).toBe(1)
    expect(run.availableLevels).toEqual(surfaceAndAloft)
    expect(run.availableFields.slice().sort()).toEqual(fields.slice().sort())
    expect(await loadForecast(selected, INTERIOR_BOUNDS)).toBe(run)
    expect(request).toHaveBeenCalledWith(replayUrl(path), undefined)
    expect(request).toHaveBeenCalledTimes(1)
    close()
    await Promise.resolve()
    close = retainForecastGrids()
    // A static host may have applied Content-Encoding already.
    request.mockResolvedValueOnce(new Response(Uint8Array.from(gunzipSync(archive))))
    expect(await loadForecast(selected, INTERIOR_BOUNDS)).not.toBe(run)
    expect(request).toHaveBeenCalledTimes(2)
  } finally {
    close()
    vi.unstubAllGlobals()
  }
})

it('rejects truncated and same-size corrupted fields before unpacking a misaligned atmosphere', () => {
  const bytes = gunzipSync(archive)
  expect(() => decodeInterior(bytes.subarray(0, -2))).toThrow(/incomplete/)
  bytes[bytes.length - 1] ^= 1
  expect(() => decodeInterior(bytes)).toThrow(/incomplete/)
})

it('keeps map values identical to the full atmosphere, preserving elevation masks and units', () => {
  const run = decodeInterior(gunzipSync(archive))
  const { width, height } = run.grid
  const centre = Math.floor((width * height) / 2)
  const last = width * height - 1
  expect(run.atmosphere).toBeTypeOf('function')
  expect(() => run.atmosphere!(3)).toThrow(RangeError)
  for (const [i, time] of run.times.entries()) {
    const atmosphere = run.atmosphere!(i)
    expect(atmosphere.issuedAt).toBe(Date.UTC(2026, 11, 29))
    expect(atmosphere.time).toBe(time)
    expect(atmosphere.sourceUrl).toBe(run.sourceUrl)
    expect(atmosphere.levels.map((plane) => plane.level)).toEqual(INTERIOR_LEVELS)
    expect(atmosphere.levels).toHaveLength(14)
    // Independent ecCodes + pyproj samples at the centre (Prince George).
    expect(atmosphere.terrain[centre]).toBe(606)
    expect(atmosphere.surfacePressure[centre]).toBeCloseTo([922.4, 922.9, 923.9][i])
    const ground = run.frame(i)
    expect(ground.u).toBe(atmosphere.u)
    expect(ground.v).toBe(atmosphere.v)
    expect(ground.fields.pressure[centre]).toBeCloseTo([994.2, 995.0, 996.4][i])
    expect(ground.fields.temperature[centre]).toBeCloseTo([2, 1.2, -0.3][i])
    expect(ground.fields.humidity[centre]).toBeCloseTo([61.5, 67.8, 76.8][i])
    expect(ground.fields.precipitation[centre]).toBeNaN()
    expect(ground.fields.cloud[centre]).toBeNaN()
    const level = atmosphere.levels.find((plane) => plane.level === 700)!
    expect(level.height[centre]).toBe([2802, 2802, 2806][i])
    const upper = run.frame(i, 700)
    expect(upper.u).toBe(level.u)
    expect(upper.v).toBe(level.v)
    expect(upper.fields.humidity).toBe(level.humidity)
    expect(upper.fields.temperature).toBe(ground.fields.temperature)
    expect(upper.fields.pressure).toBe(ground.fields.pressure)
    expect(upper.fields.humidity[centre]).toBeCloseTo([77.3, 75.1, 77.7][i])
    expect(upper.fields.humidity[0]).toBeCloseTo([84.3, 73.4, 64.7][i])
    expect(upper.u[centre]).toBeCloseTo([10.1, 9.3, 6.9][i])
    expect(upper.v[centre]).toBeCloseTo([15, 14, 12.1][i])
    expect(upper.fields.wind[centre]).toBeCloseTo(3.6 * Math.hypot(upper.u[centre], upper.v[centre]))
    const lower = run.frame(i, 850)
    expect(lower.fields.humidity.filter(Number.isFinite)).toHaveLength([8463, 8478, 8518][i])
    expect(lower.fields.humidity[last]).toBeNaN()
    expect(lower.u[last]).toBeNaN()
    expect(lower.v[last]).toBeNaN()
    expect(atmosphere.levels[0].height.filter(Number.isFinite)).toHaveLength([5, 6, 14][i])
    expect(run.frame(i, 925).fields.humidity.every(Number.isNaN)).toBe(true)
    expect(run.frame(i, 200).u.every(Number.isNaN)).toBe(true)
  }
})

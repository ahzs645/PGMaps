import { afterEach, expect, it, vi } from 'vitest'
import { forecastHours, horizonOptions, loadForecast, mapForecastCredits, type ForecastHorizon } from './index'
import { parseLive } from './live'
import { FORECAST_HOURS, PAST_HOURS, VISIBLE_HISTORY, forecastRequest } from './request'
import { BC_REPLAY_BOUNDS as bounds, REPLAY_BOUNDS } from './types'

const hour = 3_600_000
const now = Date.UTC(2026, 11, 30, 3)

it('keeps the 48-hour default, caps requested ranges and does not extend direct models or replays', () => {
  expect(FORECAST_HOURS).toBe(48)
  expect(PAST_HOURS).toBe(47)
  expect(VISIBLE_HISTORY).toBe(24)
  const limits = {
    best_match: 384,
    gfs_global: 384,
    gem_hrdps_continental: 48,
    gem_regional: 84,
    gem_global: 240,
    gem_seamless: 240,
    icon_global: 180,
    ecmwf_ifs025: 360,
    ecmwf_aifs025_single: 360,
  }
  for (const model of Object.keys(limits) as (keyof typeof limits)[]) {
    const limit = limits[model]
    expect(forecastHours(model)).toBe(48)
    expect(forecastHours(model, '7d')).toBe(Math.min(168, limit))
    expect(forecastHours(model, 'max')).toBe(limit)
    const request = forecastRequest(model, bounds, 'max')
    const params = new URL(request.url).searchParams
    expect(params.get('past_hours')).toBe('47')
    expect(params.get('forecast_hours')).toBe(String(limit))
    expect(request.hours).toBe(limit)
  }
  expect(horizonOptions('gem_hrdps_continental')).toEqual([])
  expect(horizonOptions('gem_regional').map((option) => option.value)).toEqual(['48h', 'max'])
  expect(horizonOptions('icon_global').map((option) => option.value)).toEqual(['48h', '7d', 'max'])
  expect(forecastHours('icon_seamless', 'max')).toBe(180)
  expect(forecastHours('gfs_seamless', 'max')).toBe(384)
  for (const model of ['replay', 'hrdps_replay', 'gfs_native', 'hrdps_native'] as const) {
    expect(horizonOptions(model)).toEqual([])
    expect(forecastHours(model, 'max')).toBe(0)
    expect(mapForecastCredits(model, 'max')).toBe(0)
  }
})

it('estimates weighted requests conservatively including 47 past hours and counts only queried locations', () => {
  expect(mapForecastCredits('gfs_global')).toBe(189)
  expect(mapForecastCredits('gfs_global', '7d')).toBe(189)
  expect(mapForecastCredits('gfs_global', 'max')).toBe(243)
  expect(mapForecastCredits('ecmwf_ifs025', 'max')).toBe(229)
  const { indices } = forecastRequest('gem_hrdps_continental', REPLAY_BOUNDS)
  expect(mapForecastCredits('gem_hrdps_continental', '48h', indices.length)).toBe(3 * indices.length)
})

function response(hours: number, count: number) {
  const length = PAST_HOURS + hours
  const series = (value: number) => Array<number | null>(length).fill(value)
  return Array.from({ length: count }, (_, i) => ({
    location_id: i || undefined,
    hourly_units: { temperature_2m: '°C', precipitation: 'mm' },
    hourly: {
      time: Array.from({ length }, (_, t) => now / 1000 + (t - PAST_HOURS) * 3600),
      temperature_2m: series(i),
      precipitation: series(0.5),
      surface_pressure: series(i ? 980 : 890),
      wind_speed_925hPa: series(10),
      wind_direction_925hPa: series(270),
    },
  }))
}

it('retains partially available hours and masked gaps, trimming only the unsupported tail', () => {
  const request = forecastRequest('gfs_global', bounds, 'max')
  const body = response(request.hours, request.indices.length)
  for (const { hourly } of body) {
    hourly.temperature_2m.fill(null, -10)
    hourly.precipitation.fill(null, -10)
    hourly.wind_speed_925hPa.fill(null, -10)
  }
  // One valid upper wind and a dry measurement are each usable. Pressure
  // masks the remaining 925 hPa reading and direction alone is unusable.
  body[1].hourly.wind_speed_925hPa[PAST_HOURS + 374] = 11
  body[2].hourly.precipitation[PAST_HOURS + 375] = 0
  body[0].hourly.wind_speed_925hPa[PAST_HOURS + 383] = 20
  body[3].hourly.precipitation[PAST_HOURS + 175] = null
  const run = parseLive(body, request)
  expect(run.currentIndex).toBe(24)
  expect(run.times).toHaveLength(24 + 376)
  expect(run.times[0]).toBe(now - 24 * hour)
  expect(run.times[399]).toBe(now + 375 * hour)
  expect(run.frame(398, 925).u[1]).toBeCloseTo(11)
  expect(run.frame(399).fields.precipitation[2]).toBe(0)
  expect(run.frame(399).fields.temperature[2]).toBeNaN()
  expect(run.frame(24, 925, 48).fields.precipitation[3]).toBe(24)
  expect(run.frame(24 + 177, 925, 3).fields.precipitation[3]).toBeNaN()
  expect(run.frame(24 + 178, 925, 3).fields.precipitation[3]).toBe(1.5)
  expect(run.frame(24 + 178, 925).u[0]).toBeNaN()
})

it('rejects shortened or shifted extended replies and ambiguous location ordering', () => {
  const request = forecastRequest('icon_global', bounds, '7d')
  const body = response(request.hours, request.indices.length)
  expect(() => parseLive(body, { ...request, hours: 48 })).toThrow(/inconsistent/)
  const last = body[body.length - 1]
  last.location_id = undefined
  expect(() => parseLive(body, request)).toThrow(/inconsistent/)
  last.location_id = body.length - 1
  last.hourly.time[last.hourly.time.length - 1] += 3600
  expect(() => parseLive(body, request)).toThrow(/inconsistent/)
  last.hourly.time[last.hourly.time.length - 1] -= 3600
  for (const point of body) point.hourly.time = point.hourly.time.map((t) => t + 1)
  expect(() => parseLive(body, request)).toThrow(/inconsistent/)
})

afterEach(() => {
  vi.unstubAllGlobals()
  vi.useRealTimers()
})

it('caches each range separately, never retries a rate-limited extension or substitutes a shorter result', async () => {
  vi.useFakeTimers()
  vi.setSystemTime(now)
  const get = vi.fn(async (url: string) => {
    const hours = Number(new URL(url).searchParams.get('forecast_hours'))
    return hours === 168 ? new Response('', { status: 429 }) : Response.json(response(hours, 63))
  })
  vi.stubGlobal('fetch', get)
  const load = (horizon?: ForecastHorizon) =>
    loadForecast('gfs_global', bounds, undefined, false, 'surface', undefined, horizon)
  const standard = await load()
  const full = await load('max')
  expect(standard.times).toHaveLength(72)
  expect(full.times).toHaveLength(408)
  await expect(load('7d')).rejects.toThrow(/rate-limiting/)
  expect(await load('48h')).toBe(standard)
  expect(await load('max')).toBe(full)
  expect(get).toHaveBeenCalledTimes(3)
})

it('allows longer grid bodies to stream for up to 90 seconds, without retrying on timeout', async () => {
  vi.useFakeTimers()
  vi.setSystemTime(now)
  const get = vi.fn(async (_url: string, { signal }: { signal: AbortSignal }) => ({
    ok: true,
    status: 200,
    json: () => new Promise((_resolve, reject) => signal.addEventListener('abort', () => reject(signal.reason))),
  }))
  vi.stubGlobal('fetch', get)
  const pending = loadForecast('gem_global', bounds, undefined, false, 'surface', undefined, 'max')
  const failed = expect(pending).rejects.toThrow(/too long/)
  await vi.advanceTimersByTimeAsync(89_999)
  expect(get.mock.calls[0][1].signal.aborted).toBe(false)
  await vi.advanceTimersByTimeAsync(1)
  await failed
  expect(get).toHaveBeenCalledTimes(1)
  expect(vi.getTimerCount()).toBe(0)
})

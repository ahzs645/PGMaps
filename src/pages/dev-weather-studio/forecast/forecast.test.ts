import { afterEach, describe, expect, it, vi } from 'vitest'
import { loadForecast, REPLAY_BOUNDS, sampleField } from './index'
import { parseLive } from './live'
import { FORECAST_HOURS, PAST_HOURS, forecastRequest, type GridRequest } from './request'

const grid = { west: -123, east: -122, north: 54, south: 53, width: 2, height: 2 }

it('samples a north-first grid bilinearly, including borders, without filling missing cells', () => {
  const values = new Float32Array([10, 20, 30, 40])
  expect(sampleField(grid, values, -123, 54)).toBe(10)
  expect(sampleField(grid, values, -122, 53)).toBe(40)
  expect(sampleField(grid, values, -122, 53.5)).toBe(30)
  expect(sampleField(grid, values, -122.5, 53.5)).toBe(25)
  expect(sampleField(grid, values, -122.75, 53.5)).toBe(22.5)
  expect(sampleField(grid, values, -121.99, 53.5)).toBeNaN()
  values[3] = NaN
  expect(sampleField(grid, values, -122.5, 53.5)).toBeNaN()
  expect(sampleField(grid, values, -123, 53.5)).toBe(20)
  expect(sampleField(grid, values, -122.5, 54)).toBe(15)
})

describe('live grid requests', () => {
  it('batches samples and all eight levels into a single bounded Open-Meteo request', () => {
    const request = forecastRequest('ecmwf_aifs025_single', REPLAY_BOUNDS)
    const params = new URL(request.url).searchParams
    expect(params.get('models')).toBe('ecmwf_aifs025_single')
    expect(params.get('wind_speed_unit')).toBe('ms')
    expect(params.get('timeformat')).toBe('unixtime')
    expect(params.get('cell_selection')).toBe('nearest')
    expect(params.get('past_hours')).toBe('47')
    expect(params.get('forecast_hours')).toBe('48')
    expect(params.get('elevation')?.split(',')).toEqual(Array(63).fill('nan'))
    const hourly = params.get('hourly')?.split(',')
    expect(hourly).toHaveLength(30)
    expect(hourly).toContain('wind_speed_200hPa')
    expect(hourly).toContain('wind_direction_925hPa')
    expect(hourly).toContain('surface_pressure')
    expect(params.get('latitude')?.split(',').map(Number).slice(0, 9)).toEqual(Array(9).fill(68))
    expect(params.get('longitude')?.split(',').map(Number).slice(-2)).toEqual([-107.5, -100])
  })

  it('skips out-of-domain HRDPS points without shifting the indices of valid samples', () => {
    const request = forecastRequest('gem_hrdps_continental', REPLAY_BOUNDS)
    expect(request.indices).toHaveLength(31)
    expect(request.indices[0]).toBe(2)
    expect(forecastRequest('gem_hrdps_continental', grid).indices).toHaveLength(63)
    expect(() => forecastRequest('gem_regional', { west: 139, east: 140, south: 34, north: 35 })).toThrow(/Canada/)
  })

  it('handles map world copies and rejects degenerate bounds before requesting data', () => {
    const shifted = { ...grid, west: grid.west + 360, east: grid.east + 360 }
    expect(forecastRequest('icon_global', shifted)).toEqual(forecastRequest('icon_global', grid))
    expect(() => forecastRequest('gfs_global', { ...grid, south: grid.north })).toThrow(/wider/)
  })
})

const request: GridRequest = { grid, model: 'gem_global', indices: [0, 1, 2, 3], hours: FORECAST_HOURS, url: '' }
const start = Date.UTC(2026, 0, 5, 12)

function location(i: number) {
  const hours = PAST_HOURS + FORECAST_HOURS
  const series = (value: number | null) => Array<number | null>(hours).fill(value)
  return {
    location_id: i,
    hourly: {
      time: Array.from({ length: hours }, (_, t) => start / 1000 + (t - PAST_HOURS) * 3600),
      temperature_2m: series(10 + i),
      wind_speed_10m: series(i === 3 ? 0 : 10),
      wind_direction_10m: series(i === 3 ? null : i * 90),
      wind_gusts_10m: series(15),
      wind_speed_850hPa: series(20),
      wind_direction_850hPa: series(270),
      pressure_msl: series(999),
      surface_pressure: series(i === 0 ? 820 : 960),
      precipitation: series(2),
      snowfall: series(1.5),
      rain: series(0.5),
      cloud_cover_high: series(89),
      cape: series(null),
    },
  }
}

function clearTail({ hourly }: ReturnType<typeof location>, first: number) {
  for (const [key, series] of Object.entries<(number | null)[]>(hourly)) if (key !== 'time') series.fill(null, first)
}

describe('live forecast frames', () => {
  it('starts at the current hour with the preceding day available to match recent imagery', () => {
    const run = parseLive(request.indices.map(location), request)
    expect(run.currentIndex).toBe(24)
    expect(run.times).toHaveLength(72)
    expect(run.frame(run.currentIndex!).time).toBe(start)
    expect(run.times[0]).toBe(start - 24 * 3_600_000)
    expect(run.times[71]).toBe(start + 47 * 3_600_000)
    expect(run.attribution).toContain('GDPS')
  })

  it('converts wind from meteorological directions, preserves calm, and masks buried levels by surface pressure', () => {
    const run = parseLive(request.indices.map(location), request)
    const frame = run.frame(0)
    expect(frame.u[0]).toBeCloseTo(0)
    expect(frame.v[0]).toBeCloseTo(-10)
    expect(frame.u[1]).toBeCloseTo(-10)
    expect(frame.v[2]).toBeCloseTo(10)
    expect(frame.fields.wind[3]).toBe(0)
    expect(frame.fields.gust[0]).toBeCloseTo(54)
    expect(frame.fields.wind[0]).toBeCloseTo(36)
    expect(frame.fields.pressure[0]).toBe(999)
    expect(frame.cloudLayers.high[0]).toBe(89)
    expect(run.availableFields).not.toContain('cape')
    expect(run.availableLevels).toEqual(['surface', 850])
    const upper = run.frame(0, 850)
    expect(upper.fields.wind[0]).toBeNaN()
    expect(upper.u[1]).toBeCloseTo(20)
    expect(upper.fields.wind[1]).toBeCloseTo(72)
    expect(upper.fields.gust).toBe(frame.fields.gust)
  })

  it('includes history in trailing totals, preserving a missing step in only the affected field and window', () => {
    const data = request.indices.map(location)
    data[0].hourly.precipitation[PAST_HOURS - 1] = null
    const run = parseLive(data, request)
    const amounts = run.frame(24, 'surface', 48).fields
    expect(amounts.precipitation[0]).toBeNaN()
    expect(amounts.precipitation[1]).toBe(96)
    expect(amounts.snow[0]).toBe(72)
    expect(amounts.rain[0]).toBe(24)
    expect(run.frame(24).fields.precipitation[0]).toBe(2)
    expect(run.frame(26, 'surface', 3).fields.precipitation[0]).toBe(6)
    expect(run.frame(0, 'surface', 24).fields.precipitation[0]).toBe(48)
    expect(run.frame(0, 'surface', 48).fields.precipitation[0]).toBeNaN()
    expect(run.frame(47, 'surface', 72).fields.precipitation[1]).toBeNaN()
    expect(run.frame(48, 'surface', 72).fields.precipitation[1]).toBe(144)
  })

  it('drops trailing empty hours and leaves regional holes unfilled', () => {
    const data = [location(0), location(1)]
    data.forEach((point) => clearTail(point, -5))
    const run = parseLive(data, { ...request, indices: [1, 3] })
    expect(run.times).toHaveLength(67)
    expect(run.frame(0).fields.temperature).toEqual(new Float32Array([NaN, 10, NaN, 11]))
    expect(() => run.frame(67)).toThrow(/outside/)
  })

  it('preserves gaps in time and rejects a response containing only past data', () => {
    const data = request.indices.map(location)
    for (const { hourly } of data) {
      hourly.temperature_2m[PAST_HOURS - 1] = null
      hourly.wind_direction_10m[PAST_HOURS - 1] = null
    }
    const run = parseLive(data, request)
    expect(run.frame(23).fields.temperature[0]).toBeNaN()
    expect(run.frame(23).u[0]).toBeNaN()
    expect(run.frame(24).fields.temperature[0]).toBe(10)
    data.forEach((point) => clearTail(point, PAST_HOURS))
    expect(() => parseLive(data, request)).toThrow(/No forecast values/)
  })

  it('rejects missing, reordered, or misaligned samples before any grid is published', () => {
    const data = request.indices.map(location)
    expect(() => parseLive(data.slice(1), request)).toThrow(/incomplete/)
    expect(() => parseLive([...data].reverse(), request)).toThrow(/incomplete/)
    data[1].hourly.time[2] += 3600
    expect(() => parseLive(data, request)).toThrow(/inconsistent/)
  })

  it('rejects conflicting units and truncated series, allowing unsupported all-null quantities', () => {
    const data = request.indices.map((i) => ({
      ...location(i),
      hourly_units: { cape: 'undefined', wind_speed_850hPa: 'm/s' },
    }))
    expect(parseLive(data, request).availableFields).not.toContain('cape')
    data[0].hourly_units.wind_speed_850hPa = 'km/h'
    expect(() => parseLive(data, request)).toThrow(/inconsistent/)
    data[0].hourly_units.wind_speed_850hPa = 'm/s'
    data[2].hourly.snowfall.shift()
    expect(() => parseLive(data, request)).toThrow(/inconsistent/)
  })
})

describe('forecast loading', () => {
  afterEach(() => {
    vi.unstubAllGlobals()
    vi.useRealTimers()
  })

  it('avoids duplicate requests on cancellation and repeated selection, supports refresh, and does not fall back on failure', async () => {
    vi.useFakeTimers()
    vi.setSystemTime(start)
    const body = Array.from({ length: 63 }, (_, i) => location(i))
    const fetcher = vi.fn(async () => Response.json(body))
    vi.stubGlobal('fetch', fetcher)
    const controller = new AbortController()
    const pending = loadForecast('icon_global', grid, controller.signal)
    controller.abort()
    await expect(pending).rejects.toMatchObject({ name: 'AbortError' })
    expect(fetcher).not.toHaveBeenCalled()
    const run = await loadForecast('icon_global', grid)
    expect(await loadForecast('icon_global', grid)).toBe(run)
    expect(fetcher).toHaveBeenCalledTimes(1)
    expect(await loadForecast('icon_global', grid, undefined, true)).not.toBe(run)
    expect(fetcher).toHaveBeenCalledTimes(2)
    fetcher.mockResolvedValueOnce(new Response('', { status: 429 }))
    await expect(loadForecast('ecmwf_ifs025', grid)).rejects.toThrow(/rate-limiting/)
    vi.setSystemTime(start + 601_000)
    fetcher.mockResolvedValueOnce(new Response('', { status: 503 }))
    await expect(loadForecast('icon_global', grid)).rejects.toThrow(/503/)
    expect(fetcher).toHaveBeenCalledTimes(4)
  })

  it('rejects expired responses and times out stalled transfers', async () => {
    vi.useFakeTimers()
    vi.setSystemTime(start + 24 * 3_600_000)
    const old = Array.from({ length: 63 }, (_, i) => location(i))
    vi.stubGlobal('fetch', async () => Response.json(old))
    await expect(loadForecast('best_match', grid)).rejects.toThrow(/expired/)
    vi.setSystemTime(start - 3_600_000)
    await expect(loadForecast('best_match', grid)).rejects.toThrow(/misdated/)
    vi.stubGlobal(
      'fetch',
      (_url: string, { signal }: { signal: AbortSignal }) =>
        new Promise((_resolve, reject) => signal.addEventListener('abort', () => reject(signal.reason))),
    )
    const failed = expect(loadForecast('best_match', grid)).rejects.toThrow(/too long/)
    await vi.advanceTimersByTimeAsync(60_000)
    await failed
    expect(vi.getTimerCount()).toBe(0)
  })

  it('does not cache a late body after a model switch or reuse data across the UTC hour', async () => {
    vi.useFakeTimers()
    vi.setSystemTime(start + 3_599_000)
    const body = Array.from({ length: 63 }, (_, i) => location(i))
    let finish!: (response: Response) => void
    const pending = new Promise<Response>((resolve) => {
      finish = resolve
    })
    const fetcher = vi.fn(async () => Response.json(body)).mockReturnValueOnce(pending)
    vi.stubGlobal('fetch', fetcher)
    const controller = new AbortController()
    const cancelled = loadForecast('gfs_global', grid, controller.signal)
    await Promise.resolve()
    expect(fetcher).toHaveBeenCalledTimes(1)
    controller.abort()
    finish(Response.json(body))
    await expect(cancelled).rejects.toMatchObject({ name: 'AbortError' })
    await loadForecast('gfs_global', grid)
    expect(fetcher).toHaveBeenCalledTimes(2)
    vi.setSystemTime(start + 3_600_000)
    fetcher.mockResolvedValueOnce(new Response('', { status: 503 }))
    await expect(loadForecast('gfs_global', grid)).rejects.toThrow(/503/)
    expect(fetcher).toHaveBeenCalledTimes(3)
  })
})

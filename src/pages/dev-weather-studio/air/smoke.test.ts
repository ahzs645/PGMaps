import { afterEach, describe, expect, it, vi } from 'vitest'
import { createElement } from 'react'
import { renderToStaticMarkup } from 'react-dom/server'
import { act, create, type ReactTestRenderer } from 'react-test-renderer'
import type { Map as MapLibre } from 'maplibre-gl'
import { mountScalarRaster } from '../fields/raster'
import { forecastRequest } from '../forecast/request'
import { HOUR } from '../time'
import {
  CAMS_FIELDS,
  camsRequest,
  isCamsField,
  loadCams,
  parseCams,
  smokeFrame,
  stationPm25,
  type CamsField,
} from './cams'
import { CamsCredit } from './CamsCredit'
import { useCamsHour, useSmokeForecast } from './smoke'

const bounds = { west: -140, east: -109, south: 45, north: 61 }
const grid = camsRequest(bounds).grid
const now = Date.UTC(2026, 11, 29, 19)

vi.mock('../fields/raster', () => ({ mountScalarRaster: vi.fn() }))

function hourly(time = now) {
  return Array.from({ length: grid.width * grid.height }, (_, i) => ({
    location_id: i || undefined,
    hourly_units: { time: 'unixtime', pm2_5: 'μg/m³' },
    hourly: {
      time: Array.from({ length: 72 }, (_, j) => (time + (j - 24) * HOUR) / 1000),
      pm2_5: Array.from({ length: 72 }, (_, j): number | null => j + i),
    },
  }))
}

afterEach(() => {
  vi.useRealTimers()
  vi.unstubAllGlobals()
  vi.clearAllMocks()
})

describe('CAMS global PM2.5 forecast', () => {
  it('batches live fields in one query on the wind grid while keeping the BC capture URL unchanged', () => {
    const params = new URL(camsRequest(bounds, 'live').url).searchParams
    const wind = new URL(forecastRequest('gem_seamless', bounds).url).searchParams
    expect(params.get('latitude')).toBe(wind.get('latitude'))
    expect(params.get('longitude')).toBe(wind.get('longitude'))
    expect(params.get('latitude')?.split(',')).toHaveLength(63)
    expect(params.get('hourly')).toBe('pm2_5,dust,aerosol_optical_depth')
    expect(new URL(camsRequest(bounds).url).searchParams.get('hourly')).toBe('pm2_5')
    expect(params.get('domains')).toBe('cams_global')
    expect(params.get('past_hours')).toBe('24')
    expect(params.get('forecast_hours')).toBe('48')
  })

  it('keeps zeroes, gaps and the real time of the closest hourly frame', () => {
    const body = hourly()
    body[1].hourly.pm2_5[0] = null
    body[2].hourly.pm2_5[0] = -1
    for (const p of body) p.hourly.pm2_5[1] = null
    body[0].hourly.pm2_5[1] = 0
    const run = parseCams(body, grid)
    expect(run.frames[0].values.slice(0, 4)).toEqual(Float32Array.of(0, NaN, NaN, 3))
    expect(run.frames[0]).toMatchObject({ time: now - 24 * HOUR, drawable: true, count: 61 })
    expect(run.frames[1]).toMatchObject({ drawable: false, count: 1 })
    expect(smokeFrame(run, null)).toMatchObject({ time: now, count: 63 })
    expect(smokeFrame(run, now + HOUR / 2)?.time).toBe(now)
    expect(smokeFrame(run, now + HOUR / 2 + 1)?.time).toBe(now + HOUR)
    expect(smokeFrame(run, now + 47 * HOUR)?.time).toBe(now + 47 * HOUR)
    expect(smokeFrame(run, now + 48 * HOUR)).toBeNull()
    expect(smokeFrame(run, now - 25 * HOUR)).toBeNull()
  })

  it('rejects reordered locations, shifted times, truncated arrays and incompatible units', () => {
    const body = hourly()
    expect(() => parseCams(body.slice(1), grid)).toThrow(/inconsistent/)
    body[1].location_id = 0
    expect(() => parseCams(body, grid)).toThrow(/inconsistent/)
    body[1].location_id = 1
    body[2].hourly.time[2]++
    expect(() => parseCams(body, grid)).toThrow(/inconsistent/)
    body[2].hourly.time[2]--
    body[2].hourly_units.pm2_5 = 'ppm'
    expect(() => parseCams(body, grid)).toThrow(/inconsistent/)
  })

  it('compares PM2.5 only where station and model both report the exact same hour', () => {
    const data = hourly()
    data[1].hourly.pm2_5[25] = null
    const run = parseCams(data, grid)
    const station = {
      lng: grid.west + (grid.east - grid.west) / (2 * (grid.width - 1)),
      lat: grid.north - (grid.north - grid.south) / (2 * (grid.height - 1)),
    }
    // Centre of the NW cell, halfway between each of four neighbouring grid samples.
    expect(stationPm25(run, station, now, 0)).toBeCloseTo(29)
    expect(stationPm25(run, { lng: grid.west, lat: grid.north }, now - 24 * HOUR, 0)).toBe(0)
    expect(stationPm25(run, station, now, null)).toBeNull()
    expect(stationPm25(run, station, null, 0)).toBeNull()
    expect(stationPm25(run, station, now + HOUR / 4, 0)).toBeNull()
    expect(stationPm25(run, station, now + HOUR, 0)).toBeNull()
    expect(stationPm25(run, station, now - 25 * HOUR, 0)).toBeNull()
    expect(stationPm25(run, { ...station, lng: grid.east + 1 }, now, 0)).toBeNull()
    expect(stationPm25(undefined, station, now, 0)).toBeNull()
  })

  it('honours cancellation and rate limits, rejects stale runs and reuses recent responses only', async () => {
    vi.useFakeTimers()
    vi.setSystemTime(now)
    const get = vi
      .fn()
      .mockResolvedValueOnce(new Response('', { status: 429 }))
      .mockResolvedValueOnce(Response.json(hourly(now - 24 * HOUR)))
      .mockImplementation(async () => Response.json(hourly(Date.now())))
    vi.stubGlobal('fetch', get)
    const controller = new AbortController()
    const dropped = loadCams(bounds, controller.signal)
    controller.abort()
    await expect(dropped).rejects.toThrow()
    expect(get).not.toHaveBeenCalled()
    const signal = new AbortController().signal
    await expect(loadCams(bounds, signal)).rejects.toThrow(/limiting/)
    expect(get).toHaveBeenCalledTimes(1)
    await expect(loadCams(bounds, signal)).rejects.toThrow(/window/)
    const run = await loadCams(bounds, signal)
    await expect(loadCams(bounds, signal)).resolves.toBe(run)
    expect(get).toHaveBeenCalledTimes(3)
    vi.setSystemTime(now + HOUR)
    const next = await loadCams(bounds, signal)
    expect(next).not.toBe(run)
    expect(next.times[24]).toBe(now + HOUR)
  })

  it('skips disabled and archive requests, seeks without fetching, and clears a failed refresh', async () => {
    vi.useFakeTimers()
    vi.setSystemTime(now)
    const get = vi
      .fn()
      .mockResolvedValueOnce(Response.json(hourly()))
      .mockResolvedValueOnce(new Response('', { status: 503 }))
    vi.stubGlobal('fetch', get)
    const map = {} as MapLibre
    const update = vi.fn(),
      dispose = vi.fn()
    vi.mocked(mountScalarRaster).mockReturnValue({ update, dispose })
    type Forecast = ReturnType<typeof useSmokeForecast>
    function Readout({ forecast }: { forecast: Forecast }) {
      return createElement('button', { onClick: forecast.refresh }, forecast.status.state)
    }
    function Probe({ enabled, time }: { enabled: boolean; time: number | null }) {
      const hour = useCamsHour()
      const forecast = useSmokeForecast({
        hour,
        enabled,
        time,
        map,
        beforeId: 'borders',
        grid: { ...bounds, west: -138 },
      })
      return createElement(Readout, { forecast })
    }
    let tree!: ReactTestRenderer
    const state = (): Forecast => tree.root.findByType(Readout).props.forecast
    act(() => {
      tree = create(createElement(Probe, { enabled: false, time: null }))
    })
    expect(state().status.state).toBe('idle')
    const render = (time: number | null) =>
      act(async () => {
        tree.update(createElement(Probe, { enabled: true, time }))
      })
    await render(0)
    expect(state().status.state).toBe('empty')
    expect(get).not.toHaveBeenCalled()
    await render(null)
    expect(state().status).toMatchObject({ state: 'ready', count: 63, asOf: now })
    expect(state().legend).toMatchObject({ unit: 'µg/m³', label: 'CAMS PM2.5' })
    act(() => {
      vi.advanceTimersByTime(HOUR)
    })
    expect(state().time).toBe(now + HOUR)
    expect(update).toHaveBeenLastCalledWith(
      state().frame,
      expect.any(Function),
      0.82,
      'borders',
      expect.stringContaining('Copernicus'),
    )
    await render(now + 4 * HOUR)
    expect(state().frame?.values[0]).toBe(28)
    expect(state().time).toBe(now + 4 * HOUR)
    expect(get).toHaveBeenCalledTimes(1)
    await render(0)
    expect(state().status.state).toBe('empty')
    expect(state().frame).toBeNull()
    expect(state().times).toHaveLength(72)
    await render(now)
    expect(state().time).toBe(now)
    expect(get).toHaveBeenCalledTimes(1)
    await act(async () => {
      tree.root.findByType('button').props.onClick()
    })
    expect(get).toHaveBeenCalledTimes(2)
    expect(state().status.state).toBe('error')
    expect(state().legend).toBeNull()
    expect(state().frame).toBeNull()
    expect(update.mock.calls[update.mock.calls.length - 1][0]).toBeNull()
    act(() => tree.unmount())
    expect(dispose).toHaveBeenCalled()
  })
})

// Open-Meteo returns a blank unit for dimensionless AOD. A real zero dust
// concentration is common in BC, even on days with nonzero PM2.5 and AOD.
function withAerosols() {
  return hourly().map((point, i) => ({
    ...point,
    hourly_units: { ...point.hourly_units, dust: 'μg/m³', aerosol_optical_depth: '' },
    hourly: {
      ...point.hourly,
      dust: Array.from({ length: 72 }, (_, j): number | null => i + Math.abs(24 - j)),
      aerosol_optical_depth: Array.from({ length: 72 }, (_, j): number | null => (i + j) / 100),
    },
  }))
}

describe('CAMS near-surface dust and whole-column aerosol optical depth', () => {
  it('keeps units distinct, rejects unknown saved fields and names the correct credit', () => {
    const valid = ['pm25', 'dust', 'aod']
    expect([...valid, 'aerosol_optical_depth', 'smoke', '', 'constructor', undefined, {}].filter(isCamsField)).toEqual(
      valid,
    )
    expect(CAMS_FIELDS.dust.units).toBe('µg/m³')
    expect(CAMS_FIELDS.aod.units).toBe('unitless')
    expect(CAMS_FIELDS.pm25.description).toContain('100 µg/m³ or more')
    expect(CAMS_FIELDS.dust.description).toContain('1,000 µg/m³ or more')
    expect(CAMS_FIELDS.aod.description).toContain('2 or more')
    const credit = (field: CamsField, replay = false) =>
      renderToStaticMarkup(createElement(CamsCredit, { time: now, field, replay }))
    expect(credit('aod')).toMatch(/whole-column aerosol optical depth.*Open-Meteo.*Copernicus/)
    expect(credit('dust')).toContain('near-surface mineral dust')
    expect(credit('aod', true)).toContain('surface PM2.5')
  })

  it('preserves missing cells by product and never substitutes dust or AOD for station PM2.5', () => {
    const data = withAerosols()
    data[1].hourly.dust[24] = null
    data[2].hourly.dust[24] = -1
    data[3].hourly.dust[24] = Number.MAX_VALUE
    data[4].hourly.aerosol_optical_depth[24] = -0.1
    data[5].hourly.aerosol_optical_depth[24] = NaN
    data[6].hourly.aerosol_optical_depth[24] = null
    for (const point of data) point.hourly.aerosol_optical_depth[25] = null
    const run = parseCams(data, grid)
    expect(run.available).toEqual(['pm25', 'dust', 'aod'])
    expect(smokeFrame(run, null, 'dust')?.values.slice(0, 4)).toEqual(Float32Array.of(0, NaN, NaN, NaN))
    expect(smokeFrame(run, now, 'aod')?.values[0]).toBeCloseTo(0.24)
    expect(smokeFrame(run, now, 'aod')).toMatchObject({ field: 'aod', count: 60, drawable: true })
    expect(smokeFrame(run, now + HOUR, 'aod')).toMatchObject({ time: now + HOUR, count: 0, drawable: false })
    expect(smokeFrame(run, now + HOUR, 'dust')).toMatchObject({ field: 'dust', count: 63, drawable: true })
    expect(stationPm25(run, { lng: grid.west, lat: grid.north }, now, 2)).toBe(24)
  })

  it('omits unsupported optional products without relabelling concentrations or dropping other fields', () => {
    const data = withAerosols()
    data[0].hourly_units.aerosol_optical_depth = 'µg/m³'
    const noDepth = parseCams(data, grid)
    expect(noDepth.available).toEqual(['pm25', 'dust'])
    expect(smokeFrame(noDepth, now, 'aod')).toBeNull()
    data[0].hourly_units.aerosol_optical_depth = ''
    data[1].hourly.dust.pop()
    expect(parseCams(data, grid).available).toEqual(['pm25', 'aod'])
    data[2].hourly_units.aerosol_optical_depth = 'm'
    expect(parseCams(data, grid).available).toEqual(['pm25'])
    const sparse = withAerosols()
    for (const point of sparse) point.hourly.dust.fill(null)
    expect(parseCams(sparse, grid).available).toEqual(['pm25', 'aod'])
    expect(parseCams(hourly(), grid).available).toEqual(['pm25'])
  })

  it('switches field and hour from the same response, updates legends and clears missing rasters', async () => {
    vi.useFakeTimers()
    vi.setSystemTime(now)
    const data = withAerosols()
    for (const p of data) p.hourly.dust[25] = null
    const get = vi.fn().mockResolvedValueOnce(Response.json(data)).mockResolvedValueOnce(Response.json(hourly()))
    vi.stubGlobal('fetch', get)
    const map = {} as MapLibre
    const update = vi.fn()
    vi.mocked(mountScalarRaster).mockReturnValue({ update, dispose: vi.fn() })
    type Forecast = ReturnType<typeof useSmokeForecast>
    function Status({ forecast }: { forecast: Forecast }) {
      return createElement('button', { onClick: forecast.refresh }, forecast.status.message)
    }
    function Probe({ field, time }: { field: CamsField; time: number }) {
      const forecast = useSmokeForecast({ hour: now, map, enabled: true, grid: { ...bounds, west: -136 }, field, time })
      return createElement(Status, { forecast })
    }
    let tree!: ReactTestRenderer
    const current = (): Forecast => tree.root.findByType(Status).props.forecast
    const show = (field: CamsField, time = now) =>
      act(async () => {
        const el = createElement(Probe, { field, time })
        if (tree) tree.update(el)
        else tree = create(el)
      })
    await show('dust')
    expect(mountScalarRaster).toHaveBeenCalledWith(map, 'weather-studio-cams-pm25')
    expect(new URL(get.mock.calls[0][0]).searchParams.get('hourly')).toBe('pm2_5,dust,aerosol_optical_depth')
    expect(current().available).toEqual(['pm25', 'dust', 'aod'])
    expect(current().frame?.field).toBe('dust')
    expect(current().frame?.values[0]).toBe(0)
    expect(current().legend).toMatchObject({ label: 'CAMS dust', unit: 'µg/m³', decimals: 1 })
    expect(current().status.message).toMatch(/CAMS dust.*Near surface.*19:00 UTC/)
    const run = current().run
    await show('aod')
    expect(current().run).toBe(run)
    expect(current().frame?.values[0]).toBeCloseTo(0.24)
    expect(current().legend).toMatchObject({ label: 'CAMS aerosol optical depth', unit: 'unitless', decimals: 3 })
    expect(current().attribution).toMatch(/Copernicus.*aerosol optical depth.*Whole column.*CC BY 4.0/)
    expect(update).toHaveBeenLastCalledWith(
      current().frame,
      expect.any(Function),
      0.82,
      undefined,
      expect.stringContaining('Whole column'),
    )
    await show('dust', now + HOUR)
    expect(current().frame).toBeNull()
    expect(current().status.state).toBe('empty')
    expect(current().legend).toBeNull()
    expect(update.mock.calls[update.mock.calls.length - 1][0]).toBeNull()
    await show('pm25', now + HOUR)
    expect(current().frame?.values[0]).toBe(25)
    expect(current().legend?.label).toBe('CAMS PM2.5')
    expect(get).toHaveBeenCalledTimes(1)
    await show('aod')
    await act(async () => current().refresh())
    expect(get).toHaveBeenCalledTimes(2)
    expect(current().available).toEqual(['pm25'])
    expect(current().status.message).toMatch(/optical depth is missing/)
    expect(current().frame).toBeNull()
    act(() => tree.unmount())
  })
})

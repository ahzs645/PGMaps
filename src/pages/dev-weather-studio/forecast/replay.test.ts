import { readFileSync } from 'node:fs'
import { gunzipSync } from 'node:zlib'
import { expect, it, vi } from 'vitest'
import { decodeReplay, loadBcReplay, loadReplay } from './replay'
import { pressureAnomalies } from './pressureNormal'
import { FORECAST_FIELDS, REPLAY_BOUNDS, WIND_LEVELS, sampleField, supportsField } from './index'

const normalPath = 'weather-studio/era5-pacific-1990-2019.json.gz'
const ivtPath = 'weather-studio/ivt-pacific-20241119.bin.gz'
const path = 'weather-studio/gfs-pacific-20241119.bin.gz'
const archive = readFileSync(new URL('../../../../public/' + path, import.meta.url))
const normal = readFileSync(new URL('../../../../public/' + normalPath, import.meta.url))

// Decode the full 5 MB archive through the browser stream API, including on busy CI workers.
it('decodes the GFS replay with real geolocation, masks and cyclone evolution', { timeout: 30_000 }, async () => {
  const ivt = readFileSync(new URL('../../../../public/' + ivtPath, import.meta.url))
  const fetcher = vi.fn(async (url: string) => {
    const data = url.endsWith(normalPath) ? normal : url.endsWith(ivtPath) ? ivt : archive
    return new Response(Uint8Array.from(data))
  })
  vi.stubGlobal('fetch', fetcher)
  const run = await loadReplay().finally(() => vi.unstubAllGlobals())
  expect(fetcher).toHaveBeenCalledWith(import.meta.env.BASE_URL + path, { signal: undefined })
  expect(fetcher).toHaveBeenCalledWith(import.meta.env.BASE_URL + normalPath, undefined)
  expect(fetcher).toHaveBeenCalledWith(import.meta.env.BASE_URL + ivtPath, undefined)
  expect(run.grid).toEqual({ ...REPLAY_BOUNDS, width: 121, height: 69 })
  expect(run.availableFields).toEqual(FORECAST_FIELDS)
  expect(run.availableLevels).toEqual(WIND_LEVELS)
  expect(run.times).toHaveLength(24)
  expect(run.times[0]).toBe(Date.UTC(2024, 10, 19, 3))
  expect(run.times[23]).toBe(Date.UTC(2024, 10, 22))
  const peak = run.frame(7)
  expect(peak.time).toBe(Date.UTC(2024, 10, 20))
  expect(peak.accumulationHours).toBe(3)
  // Pinned NOAA GRIB2 values at 24h lead and the maximum forecast gust in this domain.
  expect(sampleField(run.grid, peak.fields.pressure, -132, 46.5)).toBeCloseTo(943.8)
  // The original WeatherBench 2 ERA5 chunk at 228° E, 46.5° N, ordinal
  // day 325, 00 and 06 UTC gives 1013.27325 and 1013.7649 hPa.
  const center = 43 * 121 + 56
  function reference(frame: number, index = center) {
    const { pressure, pressureAnomaly } = run.frame(frame).fields
    return pressure[index] - pressureAnomaly[index]
  }
  expect(reference(7)).toBeCloseTo(1013.27325, 2)
  expect(reference(9)).toBeCloseTo(1013.7649, 2)
  expect(reference(8)).toBeCloseTo((1013.27 + 1013.76) / 2, 3)
  expect(reference(0)).toBeCloseTo((1013.31 + 1013.8) / 2, 3)
  expect(reference(23)).toBeCloseTo(1013.22, 2)
  expect(reference(7, 0)).toBeCloseTo(1010.8744, 3)
  expect(reference(7, 121 * 69 - 1)).toBeCloseTo(1016.9189, 3)
  expect(peak.fields.pressureAnomaly[center]).toBeCloseTo(-69.47)
  expect(run.frame(7, 500).fields.pressureAnomaly).toBe(peak.fields.pressureAnomaly)
  expect(run.frame(7, 500, 24).fields.ivt).toBe(peak.fields.ivt)
  expect(peak.fields.ivt).toHaveLength(121 * 69)
  // Check the derived GFS column transport at specific nodes to pin frame
  // order, north-west origin and a different peak location at +24 h.
  const first = run.frame(0).fields.ivt
  expect(first[0]).toBe(10)
  expect(first[first.length - 1]).toBe(95)
  expect(first[54 * 121 + 21]).toBe(1285)
  expect(peak.fields.ivt[center]).toBe(319)
  expect(peak.fields.ivt[58 * 121 + 63]).toBe(1054)
  expect(sampleField(run.grid, peak.fields.temperature, -132, 46.5)).toBeCloseTo(11.4)
  expect(Math.max(...peak.fields.gust)).toBeCloseTo(151.6)
  expect(Math.min(...run.frame(3).fields.pressure)).toBeCloseTo(981.9)
  const later = run.frame(8)
  expect(later.u.some((value, i) => value !== peak.u[i])).toBe(true)
  expect(peak.u.every(Number.isFinite)).toBe(true)
  expect(run.frame(7, 925).u.some(Number.isNaN)).toBe(true)
  expect(run.frame(7, 250).u.every(Number.isFinite)).toBe(true)
  expect(Math.max(...run.frame(7, 250).fields.wind)).toBeCloseTo(304.03, 1)
  expect(peak.cloudLayers.low.some((value, i) => value !== peak.cloudLayers.high[i])).toBe(true)

  const window = run.frame(7, 'surface', 24)
  expect(window).toBe(run.frame(7, 'surface', 24))
  expect(window.fields.precipitation).toBe(run.frame(7, 500, 24).fields.precipitation)
  expect(run.frame(6, 'surface', 24).fields.precipitation.every(Number.isNaN)).toBe(true)
  const intervals = run.times.slice(0, 8).map((_, i) => run.frame(i).fields.precipitation)
  expect(
    window.fields.precipitation.every(
      (p, i) =>
        p === intervals.reduce((total, values) => total + values[i], 0) &&
        p === window.fields.rain[i] + window.fields.snow[i],
    ),
  ).toBe(true)
})

it('keeps the GFS fields and climatology usable if the IVT archive is truncated', async () => {
  const fetcher = vi.fn(async (url: string) => {
    if (url.endsWith(ivtPath)) return new Response(new Uint8Array(12))
    return new Response(Uint8Array.from(url.endsWith(normalPath) ? normal : gunzipSync(archive)))
  })
  vi.stubGlobal('fetch', fetcher)
  const run = await loadReplay().finally(() => vi.unstubAllGlobals())
  expect(run.availableFields).toEqual(FORECAST_FIELDS.filter((key) => key !== 'ivt'))
  const { ivt, precipitation, rain, snow, pressureAnomaly } = run.frame(7, 700, 24).fields
  expect(ivt.every(Number.isNaN)).toBe(true)
  expect(pressureAnomaly.some(Number.isFinite)).toBe(true)
  expect(precipitation.every((value, i) => value === rain[i] + snow[i])).toBe(true)
  expect(supportsField(run, 'ivt')).toBe(false)
  expect(supportsField(null, 'ivt', 'replay')).toBe(true)
  expect(supportsField(null, 'ivt', 'gfs_global')).toBe(false)
  expect(supportsField(null, 'ivt', 'gfs_native')).toBe(false)
})

it('rejects an incomplete replay or static server error page', () => {
  expect(() => decodeReplay(new ArrayBuffer(100))).toThrow(/incomplete/)
})

it('never fills an absent, shifted or malformed climatology with an apparent anomaly', () => {
  const crop = JSON.parse(gunzipSync(normal).toString())
  const grid = { ...REPLAY_BOUNDS, width: 2, height: 2 }
  const pressure = Float32Array.of(998, 1010, 1014, NaN)
  const start = Date.UTC(2024, 10, 19)
  const sample = pressureAnomalies(crop, grid, start)
  expect(sample(start, pressure)[0]).toBeLessThan(0)
  expect(sample(start, pressure)[3]).toBeNaN()
  expect(sample(start - 1, pressure).every(Number.isNaN)).toBe(true)
  expect(pressureAnomalies(null, grid, start)(start, pressure).every(Number.isNaN)).toBe(true)
  // Same calendar date in a non-leap year would require a different day-of-year record.
  const shifted = Date.UTC(2023, 10, 19)
  expect(pressureAnomalies(crop, grid, shifted)(shifted, pressure).every(Number.isNaN)).toBe(true)
  crop.records[1].pa[0] = null
  expect(pressureAnomalies(crop, grid, start)(start, pressure).every(Number.isNaN)).toBe(true)
  expect(supportsField(null, 'pressureAnomaly', 'replay')).toBe(true)
  expect(supportsField(null, 'pressureAnomaly', 'gfs_global')).toBe(false)
  expect(supportsField(null, 'pressureAnomaly', 'gfs_native')).toBe(false)
})

it('loads the paired BC GEM capture without consulting live weather or the local clock', async () => {
  const path = 'weather-studio/gem-bc-20261229.json.gz'
  const bytes = readFileSync(new URL('../../../../public/' + path, import.meta.url))
  const fetcher = vi.fn(async () => new Response(Uint8Array.from(bytes)))
  vi.stubGlobal('fetch', fetcher)
  try {
    const run = await loadBcReplay()
    expect(run.model).toBe('gem_seamless')
    expect(run.attribution).toMatch(/ECCC.*Open-Meteo.*CC BY 4.0.*replay/)
    expect(run.grid).toEqual({ west: -140, east: -109, south: 45, north: 61, width: 9, height: 7 })
    expect(run.times).toHaveLength(72)
    expect(run.currentIndex).toBe(24)
    expect(run.times[0]).toBe(Date.UTC(2026, 11, 28, 19))
    expect(run.times[24]).toBe(Date.UTC(2026, 11, 29, 19))
    expect(run.times[71]).toBe(Date.UTC(2026, 11, 31, 18))
    const frame = run.frame(24)
    expect(frame.fields.temperature[31]).toBeCloseTo(-3.3)
    expect(frame.fields.pressure[31]).toBeCloseTo(993.8)
    expect(run.availableFields).not.toContain('pressureAnomaly')
    expect(frame.fields.pressureAnomaly.every(Number.isNaN)).toBe(true)
    expect(run.availableFields).not.toContain('ivt')
    expect(frame.fields.ivt.every(Number.isNaN)).toBe(true)
    expect(frame.fields.wind[31]).toBeCloseTo(2.3 * 3.6)
    expect(run.frame(24, 250).fields.wind[31]).toBeCloseTo(15.33 * 3.6)
    expect(run.frame(23).v.some((value, i) => value !== frame.v[i])).toBe(true)
    expect(await loadBcReplay()).toBe(run)
    expect(fetcher).toHaveBeenCalledTimes(1)
    expect(fetcher).toHaveBeenCalledWith(import.meta.env.BASE_URL + path, undefined)
  } finally {
    vi.unstubAllGlobals()
  }
})

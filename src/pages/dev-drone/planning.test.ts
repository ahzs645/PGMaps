import { closestFire, parseFires } from './wildfires'
import { describe, expect, it } from 'vitest'
import { compareWeather, effectiveLimits, endurance, manual, matchingHours, type Aircraft } from './planning'
import { conditions, currentHour, forecastDays, windAt, type Sample } from './weather'
import { selectAirspace, type Volumes } from './aviation'

const sample: Sample = {
  latitude: 54,
  longitude: -123,
  hourly: {
    time: [0, 3600, 7200],
    wind_speed_10m: [4, 1, 5],
    wind_direction_10m: [350, 0, 90],
    wind_speed_80m: [8, 2, null],
    wind_direction_80m: [10, 180, 90],
    wind_speed_120m: [12, 2, 8],
    wind_gusts_10m: [9, 3, 5],
    temperature_2m: [-1, 12, null],
    precipitation: [0, 0.2, null],
    visibility: [4000, 2000, 1000],
  },
}

describe('planning with incomplete forecast data', () => {
  it('keeps native heights and estimates 20 m as vectors through north, calm and gaps', () => {
    const wind = windAt(sample, 0, 20)
    expect(wind.speed).toBeCloseTo((16 * Math.cos(Math.PI / 18)) / 3)
    expect(wind.from).toBeCloseTo(0)
    expect(windAt(sample, 1, 20)).toEqual({ speed: 0, from: null })
    expect(windAt(sample, 2, 20)).toEqual({ speed: null, from: null })
    expect(windAt(sample, 0, 80)).toEqual({ speed: 8, from: 10 })
  })
  it('retains stricter model and pilot limits and checks gusts, height and temperature separately', () => {
    const model = { windMs: 8, minC: -10, maxC: 40 } as Aircraft
    const limits = effectiveLimits(model, { ...manual, windMs: 10, minC: 0, maxC: 50 })
    expect(limits).toMatchObject({ windMs: 8, minC: 0, maxC: 40 })
    expect(compareWeather(sample, 0, 120, limits, null).exceeded).toEqual([
      'wind at 120 m',
      'gusts at 10 m',
      'minimum temperature',
    ])
    expect(compareWeather(sample, 1, 80, limits, null).matches).toBe(true)
    expect(compareWeather(sample, 1, 80, manual, null).matches).toBe(false)
  })
  it('keeps zero thresholds, uses km and excludes unknown readings from matching windows', () => {
    const limits = { ...manual, rainMm: 0, visibilityKm: 4, kp: 4 }
    expect(compareWeather(sample, 0, 10, limits, 4).matches).toBe(true)
    expect(compareWeather(sample, 1, 10, limits, 5).exceeded).toEqual(['precipitation', 'visibility', 'Kp'])
    expect(compareWeather(sample, 2, 10, limits, null).unknown).toEqual(['precipitation', 'Kp'])
    expect(compareWeather(sample, 0, 10, limits, null).matches).toBe(false)
  })
  it('groups consecutive future samples only, with breaks at gaps', () => {
    expect(matchingHours([0, 3600, 7200, 10800, 14400, 21600], [true, true, true, false, true, true], 30)).toEqual([
      { first: 1, last: 2 },
      { first: 4, last: 4 },
      { first: 5, last: 5 },
    ])
  })
  it('separates Pacific days and selects the current hour without UTC date drift', () => {
    const times = [7, 8, 9].map((h) => Date.UTC(2025, 0, 10, h) / 1000)
    expect(forecastDays(times).map(({ start, end }) => [start, end])).toEqual([
      [0, 1],
      [1, 3],
    ])
    expect(currentHour(times, times[1] + 11)).toBe(1)
    expect(conditions(0)).toBe('Clear')
    expect(conditions(null)).toBe('—')
  })
  it('reserves part of the adjusted endurance for every battery, keeping missing duration unknown', () => {
    expect(endurance(40, 3, 25, 10)).toEqual({ perPack: 27, total: 81 })
    expect(endurance(null, 3, 25, 10)).toBeNull()
    expect(endurance(40, 1.5, 25, 10)).toBeNull()
  })
  it('distinguishes surface airspace from elevated volumes and omits FIRs', () => {
    const data = {
      type: 'FeatureCollection',
      features: [
        { category: 'fir', lower: 'GND' },
        { category: 'class', lower: 'GND' },
        { category: 'restricted', lower: '400 ft AGL' },
      ].map((properties) => ({ type: 'Feature', properties })),
    } as Volumes
    expect(selectAirspace(data, true).features.map((f) => f.properties.category)).toEqual(['class'])
    expect(selectAirspace(data, false).features.map((f) => f.properties.category)).toEqual(['class', 'restricted'])
  })
})

describe('BC Wildfire Service', () => {
  const incident = (status: string | null, lat: number) => ({
    type: 'Feature',
    properties: { FIRE_NUMBER: 'C123', FIRE_STATUS: status },
    geometry: { type: 'Point', coordinates: [-123, lat] },
  })
  it('retains unknown and under-control status while excluding extinguished fires', () => {
    const data = parseFires({
      type: 'FeatureCollection',
      features: [incident('Out', 54), incident('Under Control', 54.01), incident(null, 53)],
    })
    expect(data.features).toHaveLength(2)
    expect(closestFire(data, { lat: 54, lng: -123 }).km).toBeCloseTo(1.11, 2)
  })
  it('does not treat truncation or errors as a blank map', () => {
    expect(() =>
      parseFires({ type: 'FeatureCollection', properties: { exceededTransferLimit: true }, features: [] }),
    ).toThrow()
    expect(() => parseFires({ error: { code: 500 } })).toThrow()
    expect(() => parseFires({ type: 'FeatureCollection', features: [incident('Unknown', 95)] })).toThrow()
  })
})

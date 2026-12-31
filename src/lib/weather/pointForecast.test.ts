import { describe, expect, it } from 'vitest'

import {
  DEFAULT_POINT_MODEL,
  isPointModelKey,
  POINT_MODELS,
  pointForecastTotals,
  pointForecastUrl,
  readPointForecast,
} from './pointForecast'

/** Open-Meteo's answer in its own shape (checked 19 December 2026), cut to four hours, the last empty. */
const answer = (freezing: (number | null)[] | null, apparent: (number | null)[] = [-8.1, -9.4, null, null]) => ({
  latitude: 53.92,
  longitude: -122.75,
  utc_offset_seconds: -28800,
  timezone: 'America/Vancouver',
  timezone_abbreviation: 'GMT-8',
  elevation: 578,
  hourly: {
    time: ['2026-12-19T00:00', '2026-12-19T01:00', '2026-12-19T02:00', '2026-12-19T03:00'],
    temperature_2m: [-4.2, -5, -6, null],
    apparent_temperature: apparent,
    relative_humidity_2m: [88, 90, 91, null],
    precipitation: [0.4, 0, 1.2, null],
    snowfall: [0.28, 0, 0.84, null],
    wind_speed_10m: [12, 18, 20, null],
    wind_gusts_10m: [25, 33, 31, null],
    freezing_level_height: freezing ?? [null, null, null, null],
  },
})

describe('the point forecast', () => {
  it('asks Open-Meteo for a rounded map point, one model and the chart’s fields', () => {
    const url = pointForecastUrl([-122.7497, 53.9171], 'gem_hrdps_continental')
    expect(url).toContain('latitude=53.92&longitude=-122.75')
    expect(url).toContain('models=gem_hrdps_continental')
    expect(url).toContain(
      'hourly=temperature_2m,apparent_temperature,relative_humidity_2m,precipitation,snowfall,wind_speed_10m,wind_gusts_10m,freezing_level_height',
    )
    expect(url).toContain('forecast_days=5')
    // Instants, not one offset's wall clock, and the moment Open-Meteo's offset applies to.
    expect(url).toContain('timeformat=unixtime')
    expect(url).toContain('current=temperature_2m')
    expect(() => pointForecastUrl([200, 10], 'best_match')).toThrow(/Invalid/)
  })

  it('offers only models Open-Meteo answered, and knows which have a freezing level', () => {
    expect(POINT_MODELS.map((model) => model.key)).toEqual([
      'best_match',
      'gem_seamless',
      'gem_hrdps_continental',
      'gem_regional',
      'gem_global',
      'gfs_seamless',
      'ecmwf_ifs025',
      'icon_seamless',
    ])
    expect(POINT_MODELS.filter((model) => model.freezingLevel).map((model) => model.key)).toEqual([
      'best_match',
      'gfs_seamless',
      'icon_seamless',
    ])
    expect(isPointModelKey(DEFAULT_POINT_MODEL)).toBe(true)
    // The chart opens on a model with a freezing level.
    expect(DEFAULT_POINT_MODEL).toBe('best_match')
    expect(POINT_MODELS.find((model) => model.key === DEFAULT_POINT_MODEL)?.freezingLevel).toBe(true)
    expect(isPointModelKey('hrrr_conus')).toBe(false)
  })

  it('reads the hours, drops the empty tail and places each hour in UTC', () => {
    const read = readPointForecast(answer([1200, 1150, 900, null]), 'best_match')
    expect(read.hours).toHaveLength(3)
    expect(read.hours[0]).toMatchObject({
      time: '2026-12-19T00:00',
      temperature: -4.2,
      feelsLike: -8.1,
      snowfall: 0.28,
    })
    expect(new Date(read.hours[0].at).toISOString()).toBe('2026-12-19T08:00:00.000Z')
    expect(read.hasFreezingLevel).toBe(true)
    expect(read).toMatchObject({ timezone: 'America/Vancouver (GMT-8)', elevation: 578 })
  })

  it('fills a missing feels-like from the wind chill, and says when a model has no freezing level', () => {
    const read = readPointForecast(answer(null, [null, null, null, null]), 'gem_seamless')
    expect(read.hasFreezingLevel).toBe(false)
    // −5 °C in an 18 km/h wind: ECCC's wind chill, about −11.
    expect(Math.round(read.hours[1].feelsLike!)).toBe(-11)
  })

  it('totals the hours', () => {
    const totals = pointForecastTotals(readPointForecast(answer(null), 'gem_seamless'))
    expect(totals.precipitation).toBeCloseTo(1.6)
    expect(totals.snowfall).toBeCloseTo(1.12)
    expect(totals).toMatchObject({ maxGust: 33, min: -6, max: -4.2 })
  })

  /*
   * Open-Meteo writes every hour with one offset, the one in force when it answered (checked with curl on
   * 19 December 2026: New York from 30 October to 1 November came back at GMT-5 throughout, midnight of the 31st
   * as 05:00Z, and 1 November had no repeated 01:00). Read with that offset, every hour past a change was an hour
   * out. Asked for instants instead, each hour is placed exactly and labelled with its own offset.
   */
  const unix = (iso: string) => Date.parse(iso) / 1000
  const instants = (zone: string, offsetSeconds: number, now: string, times: string[]) => ({
    latitude: 40.71,
    longitude: -74.01,
    utc_offset_seconds: offsetSeconds,
    timezone: zone,
    timezone_abbreviation: `GMT${offsetSeconds / 3600}`,
    elevation: 27,
    current: { time: unix(now), interval: 900, temperature_2m: 1 },
    hourly: {
      time: times.map(unix),
      temperature_2m: times.map(() => 1),
      precipitation: times.map(() => 0),
    },
  })
  const labels = (data: unknown) => readPointForecast(data, 'best_match').hours.map((hour) => hour.time.slice(11))

  it('labels each hour in its own offset across the March change', () => {
    const times = ['2026-03-08T05:00:00Z', '2026-03-08T06:00:00Z', '2026-03-08T07:00:00Z', '2026-03-08T08:00:00Z']
    // Asked two days before, in standard time.
    const read = readPointForecast(instants('America/New_York', -18000, '2026-03-06T17:00:00Z', times), 'best_match')
    expect(read.hours.map((hour) => hour.time)).toEqual([
      '2026-03-08T00:00',
      '2026-03-08T01:00',
      '2026-03-08T03:00',
      '2026-03-08T04:00',
    ])
    expect(read.hours.map((hour) => new Date(hour.at).toISOString())).toEqual(times.map((t) => t.replace('Z', '.000Z')))
    // Asked on the day after the change, when Open-Meteo's offset is already daylight time.
    expect(labels(instants('America/New_York', -14400, '2026-03-08T15:00:00Z', times))).toEqual([
      '00:00',
      '01:00',
      '03:00',
      '04:00',
    ])
  })

  it('labels each hour in its own offset across the November change', () => {
    const times = ['2026-11-01T04:00:00Z', '2026-11-01T05:00:00Z', '2026-11-01T06:00:00Z', '2026-11-01T07:00:00Z']
    expect(labels(instants('America/New_York', -14400, '2026-10-30T16:00:00Z', times))).toEqual([
      '00:00',
      '01:00',
      '01:00',
      '02:00',
    ])
  })

  it('keeps Open-Meteo’s offset where this device’s time zone data differs, or has no such zone', () => {
    // Open-Meteo put Prince George at GMT-7 in December 2026; older time zone data says GMT-8. No change falls
    // within these days in either, so the labels are Open-Meteo's whatever this computer's data says.
    const times = ['2026-12-19T07:00:00Z', '2026-12-19T08:00:00Z']
    expect(labels(instants('America/Vancouver', -25200, '2026-12-19T18:00:00Z', times))).toEqual(['00:00', '01:00'])
    expect(labels(instants('Nowhere/Else', -25200, '2026-12-19T18:00:00Z', times))).toEqual(['00:00', '01:00'])
  })

  it('reports Open-Meteo’s own reason, or that the forecast is unavailable', () => {
    expect(() => readPointForecast({ error: true, reason: 'Cannot initialize model' }, 'best_match')).toThrow(
      'Cannot initialize model',
    )
    expect(() => readPointForecast({}, 'best_match')).toThrow(/could not be read/)
  })
})

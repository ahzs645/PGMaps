import { describe, expect, it } from 'vitest'
import {
  depthTrend,
  FORECAST_HOURS,
  HOUR,
  hillWarnings,
  hourIndex,
  seasonSnow,
  snowfall,
  snowForecast,
} from './skiConditions'

const here = [-122.79, 53.98] as const
const now = Date.parse('2026-12-27T12:00Z')
const request = snowForecast([here])
const times = Array.from({ length: 31 * 24 + FORECAST_HOURS }, (_, i) => now / 1000 + (i - 31 * 24) * 3600)
function response() {
  return {
    latitude: here[1],
    longitude: here[0],
    timezone: 'America/Vancouver',
    utc_offset_seconds: -25200,
    hourly_units: {
      wind_direction_10m: '°',
      temperature_2m: '°C',
      snowfall: 'cm',
      snow_depth: 'm',
      wind_speed_10m: 'km/h',
      wind_gusts_10m: 'km/h',
    },
    hourly: {
      time: [...times],
      temperature_2m: times.map(() => -3),
      snowfall: times.map(() => 0.5),
      snow_depth: times.map(() => 0.42),
      wind_speed_10m: times.map(() => 0),
      wind_direction_10m: times.map(() => 90),
      wind_gusts_10m: times.map(() => 12),
    },
  }
}
describe('GEM snow estimates and forecasts', () => {
  it('normalizes metres, timestamps and zero wind for a seven-day window and 30 local days', () => {
    const [point] = request.read(response())
    const index = hourIndex(point, now + HOUR - 1)
    expect(point.hours.slice(index)).toHaveLength(168)
    expect(point.hours[index]).toMatchObject({
      depth: 42,
      wind: 0,
      from: 90,
      snow: 0.5,
      temperature: -3,
      at: now,
      time: '2026-12-27T05:00',
    })
    expect(snowfall(point, index, 24)).toBe(12)
    expect(depthTrend(point, index)).toHaveLength(30)
    expect(depthTrend(point, index)[29]).toEqual({ date: '2026-12-27', value: 42 })
  })
  it('rejects a shifted location, changed units, missing hour or incomplete sum', () => {
    const data = response()
    expect(() => request.read({ ...data, latitude: 54.9 })).toThrow()
    expect(() => request.read({ ...data, hourly_units: { ...data.hourly_units, snow_depth: 'cm' } })).toThrow()
    const [p] = request.read(data)
    p.hours[5].snow = null
    expect(snowfall(p, 23, 24)).toBeNull()
    expect(snowfall(p, 0, 24)).toBeNull()
    expect(snowfall(p, 29, 24)).toBe(12)
    data.hourly.time.splice(4, 1)
    expect(() => request.read(data)).toThrow()
  })
  it('sums only complete local seasons and never includes today', () => {
    const season = seasonSnow([here], '2026-10-03')!
    const data = {
      latitude: here[1],
      longitude: here[0],
      daily_units: { snowfall_sum: 'cm' },
      daily: { time: ['2026-10-01', '2026-10-02'], snowfall_sum: [0, 4] },
    }
    expect(season.through).toBe('2026-10-02')
    expect(season.read(data)).toEqual([4])
    data.daily.snowfall_sum.pop()
    expect(season.read(data)).toEqual([null])
    expect(seasonSnow([here], '2027-02-01')?.season).toBe('2026/27')
    expect(seasonSnow([here], '2027-07-01')?.through).toBe('2027-05-31')
  })
})
it('shows applicable ECCC areas once, excludes cancelled, expired and nearby warnings and rejects malformed answers', () => {
  const request = hillWarnings(here, now)
  const feature = (properties: Record<string, string> = {}, west = -123) => ({
    geometry: {
      type: 'Polygon',
      coordinates: [
        [
          [west, 53],
          [west + 1, 53],
          [west + 1, 54],
          [west, 54],
          [west, 53],
        ],
      ],
    },
    properties: { alert_name_en: 'Snowfall warning', alert_type: 'warning', ...properties },
  })
  const covered = feature()
  expect(request.read({ features: [covered, covered] })).toHaveLength(1)
  // Extended and amended alerts both end with the letters "ended".
  for (const status_en of ['Extended', 'Amended'])
    expect(request.read({ features: [feature({ status_en })] })).toHaveLength(1)
  expect(
    request.read({
      features: [
        feature({ expiration_datetime: '2026-12-25T00:00Z' }),
        feature({ status_en: 'Cancelled' }),
        feature({ status_en: 'Ended' }),
        feature({}, -121),
      ],
    }),
  ).toEqual([])
  expect(() => request.read({})).toThrow()
  expect(() => request.read({ features: [{}] })).toThrow()
  expect(() => request.read({ features: [], numberMatched: 3 })).toThrow()
})

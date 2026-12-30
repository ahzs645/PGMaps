import { describe, expect, it } from 'vitest'
import { coordinatePoint, coordinates, geocoderPlaces, geocoderUrl, placeMatches } from './locations'
import { compass, reading, windFrom } from './measurements'
import { pointCsv } from './pointCsv'
import { pointForecastUrl, pointModelAvailable, readPointForecast } from './pointForecast'

describe('weather locations', () => {
  it('parses coordinates in latitude, longitude order without sending them to place search', () => {
    const point = { lat: -22.25, lng: -78.75 }
    for (const text of ['-22.25, -78.75', '22.25S 78.75W', coordinates(point)]) {
      expect(coordinatePoint(text)).toEqual(point)
      expect(geocoderUrl(text)).toBeNull()
    }
    expect(coordinatePoint('90 N, 180 E')).toEqual({ lat: 90, lng: 180 })
    expect(placeMatches('0, 0', [])).toEqual([{ lat: 0, lng: 0 }])
    for (const text of ['91, 100', '0, -220', '5W 13S', '-50S 32E', '122', '']) expect(coordinatePoint(text)).toBeNull()
  })

  it('keeps BC first among namesakes and validates external locations', () => {
    for (const query of ['PG', 'pg, BC', 'Prince George BC', 'Prince George, British Columbia']) {
      expect(placeMatches(query, [])[0]?.label).toBe('Prince George, BC')
    }
    const records = geocoderPlaces({
      results: [
        { name: 'Prince George', admin1: 'Virginia', country: 'US', latitude: 37.2, longitude: -77.3 },
        {
          name: 'Prince George',
          admin1: 'British Columbia',
          country: 'Canada',
          latitude: 53.9166,
          longitude: -122.75301,
        },
        { name: 'Nowhere', latitude: 190, longitude: -50 },
        { name: 'Missing', latitude: null, longitude: 1 },
        null,
      ],
    })
    expect(placeMatches('PRINCE GEORGE', records).map((item) => item.label)).toEqual([
      'Prince George, BC',
      'Prince George, Virginia, US',
    ])
    expect(geocoderPlaces({ generationtime_ms: 0.5 })).toEqual([])
    expect(() => geocoderPlaces({ error: true })).toThrow()
    expect(new URL(geocoderUrl('Xi’an & Tokyo')!).searchParams.get('name')).toBe('Xi’an & Tokyo')
  })
})

describe('point forecast readings', () => {
  it('converts source measurements for display only and preserves missing values', () => {
    expect(reading('temperature', 0, 'imperial')).toBe('32°F')
    expect(reading('temperature', 0.02, 'metric')).toBe('0°C')
    expect(reading('wind', 16.09344, 'imperial')).toBe('10 mph')
    expect(reading('pressure', 1013.25, 'imperial')).toBe('29.92 inHg')
    expect(reading('pressureAnomaly', 0.03, 'metric')).toBe('0 hPa')
    expect(reading('pressureAnomaly', 2.5, 'metric')).toBe('+2.5 hPa')
    expect(reading('pressureAnomaly', -69.5, 'imperial')).toBe('-2.05 inHg')
    expect(reading('ivt', 912.2, 'metric')).toBe('912 kg/(m·s)')
    expect(reading('ivt', 912.2, 'imperial')).toBe('912 kg/(m·s)')
    expect(reading('snow', 2.54, 'imperial')).toBe('1 in')
    expect(reading('rain', 25.4, 'imperial')).toBe('1 in')
    expect(reading('rain', 0.01, 'metric')).toBe('<0.1 mm')
    expect(reading('snow', 0, 'metric')).toBe('0 cm')
    expect(reading('cape', NaN, 'metric')).toBe('—')
  })

  it('reports wind from, including calm and missing vectors', () => {
    expect(compass(windFrom(3, 0))).toBe('W 270°')
    expect(compass(windFrom(0, -3))).toBe('N 0°')
    expect(compass(windFrom(-1, 1))).toBe('SE 135°')
    expect(compass(windFrom(0, 0))).toBe('—')
    expect(compass(windFrom(NaN, 1))).toBe('—')
  })

  it('requests rounded locations, explicit units and both models on a single UTC axis', () => {
    const point = { lat: 53.9166, lng: -122.753, label: 'Sensitive label' }
    const url = new URL(pointForecastUrl(point, 'gem_global', 'ecmwf_aifs025_single'))
    expect(Object.fromEntries(url.searchParams)).toMatchObject({
      latitude: '53.92',
      longitude: '-122.75',
      timeformat: 'unixtime',
      timezone: 'auto',
      cell_selection: 'nearest',
      forecast_hours: '120',
      models: 'gem_global,ecmwf_aifs025_single',
      wind_speed_unit: 'kmh',
    })
    expect(url.href).not.toContain('Sensitive')
    expect(() => pointForecastUrl({ ...point, lat: NaN }, 'best_match')).toThrow()
  })

  it('checks Canadian regional coverage for both models before querying', () => {
    const pg = { lat: 53.9166, lng: -122.753 }
    const tokyo = { lat: 35.6833, lng: 139.75 }
    for (const model of ['gem_hrdps_continental', 'gem_regional'] as const) {
      expect(pointModelAvailable(pg, model)).toBe(true)
      expect(pointModelAvailable(tokyo, model)).toBe(false)
    }
    expect(pointModelAvailable(tokyo, 'icon_seamless')).toBe(true)
  })

  const time = [1798570800, 1798574400, 1798578000]
  it('retains valid UTC times, provider offset and exact model provenance on downloads', () => {
    const { primary } = readPointForecast(
      {
        hourly: { time, temperature_2m: [3.2, 2.2, -1.8] },
        hourly_units: { temperature_2m: '°C' },
        timezone: 'America/Vancouver',
        utc_offset_seconds: -25200,
      },
      'icon_seamless',
    )
    expect(primary.localTime?.(primary.hours[0].time)).toContain('12:00')
    const csv = pointCsv({ lat: 53.9166, lng: -122.753 }, [primary])
    expect(csv).toContain(
      '"icon_seamless","point rounded to 0.01 degrees","53.92","-122.75","2026-12-29T19:00:00.000Z","10 m","2 m",""',
    )
    expect(csv).not.toContain('NaN')
    expect(csv).toContain('"https://open-meteo.com/","https://creativecommons.org/licenses/by/4.0/"')
    expect(csv.split('\r\n')).toHaveLength(4)
  })
  it('isolates paired model columns, honors coverage, and rejects unlabelled fallback', () => {
    const data = {
      hourly: {
        time,
        temperature_2m_gem_global: [0, null, -2],
        temperature_2m_gfs_global: [8, null, null],
        wind_gusts_10m: [15, 16, 21],
      },
      hourly_units: { temperature_2m_gem_global: '°C', temperature_2m_gfs_global: '°C', wind_gusts_10m: 'km/h' },
    }
    const { primary, comparison } = readPointForecast(data, 'gem_global', 'gfs_global')
    expect(primary.hours.map((hour) => hour.temperature)).toEqual([0, NaN, -2])
    expect(primary.hours[0].time).toBe(time[0] * 1000)
    expect(primary.hours[0].gust).toBeNaN()
    expect(comparison?.hours.map((hour) => hour.temperature)).toEqual([8])
    expect(() => readPointForecast(data, 'best_match', 'gfs_global')).toThrow()
  })

  it('validates hourly time, units and zeros before rendering', () => {
    const data = {
      hourly: { time, wind_speed_10m: [1, null, 0], temperature_2m: [22, 25, 30], wind_direction_10m: [180, null, 0] },
      hourly_units: { wind_speed_10m: 'km/h', temperature_2m: '°F', wind_direction_10m: '°' },
    }
    const { primary } = readPointForecast(data, 'best_match')
    expect(primary.hours.map((hour) => hour.wind)).toEqual([1, NaN, 0])
    expect(primary.hours[0].temperature).toBeNaN()
    expect(primary.hours[2].direction).toBeNaN()
    for (const invalid of [null, [], ['2026-12-29'], time.slice().reverse(), [time[0], time[2]]]) {
      expect(() => readPointForecast({ ...data, hourly: { ...data.hourly, time: invalid } }, 'best_match')).toThrow()
    }
  })
})

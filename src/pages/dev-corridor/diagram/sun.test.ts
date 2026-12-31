import { describe, expect, it } from 'vitest'
import { readWindModel, windModelUrl } from '@/lib/weather/currentModel'
import { newProject } from './model'
import { monthDate, pathsFor, skyPoint, solarDay } from './sun'

const { site, clock } = newProject(true)
describe('GeoToolkit solar path and civil time', () => {
  it('uses local time at the study centre, including the BC winter rule', () => {
    const june = solarDay(site, clock)
    expect(june.at(840).moment.toISOString()).toBe('2026-06-21T21:00:00.000Z')
    expect(june.at(june.noonMinute).altitude).toBeCloseTo(59.52, 0)
    expect(june.morning).toMatch(/^04:/)
    expect(june.evening).toMatch(/^21:/)
    const winter = solarDay(site, { ...clock, date: '2026-12-21' })
    expect(winter.at(840).moment.toISOString()).toBe('2026-12-21T21:00:00.000Z')
    expect(winter.at(winter.noonMinute).altitude).toBeCloseTo(12.66, 0)
  })
  it('accepts a fractional UTC offset, adds manual daylight saving once and clips February', () => {
    const manual = solarDay(site, { ...clock, offset: 5.75, dst: true })
    expect(manual.at(0).moment.toISOString()).toBe('2026-06-20T17:15:00.000Z')
    expect(manual.at(1439).time).toBe('23:59')
    expect(monthDate('2024-01-31', 1, 31)).toBe('2024-02-29')
    expect(monthDate('2025-05-31', 1, 31)).toBe('2025-02-28')
  })
  it('reports a spring gap and uses the first instance of a repeated time', () => {
    const eastern = { ...site, zone: 'America/New_York' }
    const spring = solarDay(eastern, { ...clock, date: '2026-03-08' })
    expect(spring.at(150).time).toBe('03:30')
    expect(spring.at(150).moment.toISOString()).toBe('2026-03-08T07:30:00.000Z')
    const fall = solarDay(eastern, { ...clock, date: '2026-11-01' })
    expect(fall.at(90).moment.toISOString()).toBe('2026-11-01T05:30:00.000Z')
    const apia = solarDay({ ...site, zone: 'Pacific/Apia' }, { ...clock, date: '2011-12-30' })
    expect(apia.actualDate).toBe('2011-12-31')
  })
  it('draws north along negative z and east along positive x', () => {
    expect(skyPoint({ altitude: 0, azimuth: 0 }, 50)).toEqual([0, 0, -50])
    expect(skyPoint({ altitude: 0, azimuth: 90 }, 50)[0]).toBeCloseTo(50)
    expect(skyPoint({ altitude: 90, azimuth: 135 }, 50)[1]).toBeCloseTo(50)
  })
  it('clips the arc to daylight, including polar night and midnight sun', () => {
    const [arc] = pathsFor(site, clock)
    expect(arc[0].altitude).toBe(0)
    expect(arc.at(-1)?.altitude).toBe(0)
    expect(arc.every((p) => p.altitude >= 0 && Number.isFinite(p.azimuth))).toBe(true)
    const pole = { ...site, lat: 82, lng: 0, zone: 'UTC' }
    expect(pathsFor(pole, { ...clock, date: '2026-12-21' })).toEqual([])
    const [allDay] = pathsFor(pole, clock)
    expect(allDay[0].minute).toBe(0)
    expect(allDay.at(-1)?.minute).toBe(1439)
  })
})
describe('the requested wind estimate', () => {
  const units = {
    time: 'unixtime',
    temperature_2m: '°C',
    wind_speed_10m: 'km/h',
    wind_direction_10m: '°',
    relative_humidity_2m: '%',
  }
  const current = {
    time: 1700000000,
    temperature_2m: 3,
    wind_speed_10m: 18,
    wind_direction_10m: 315,
    relative_humidity_2m: 42,
  }
  it('sends the rounded site coordinates and converts the speed to m/s', () => {
    const url = new URL(windModelUrl(site))
    expect(url.searchParams.get('latitude')).toBe(site.lat.toFixed(2))
    expect(url.searchParams.get('longitude')).toBe(site.lng.toFixed(2))
    expect(readWindModel({ current_units: units, current })).toEqual({
      asOf: 1700000000000,
      temperature: 3,
      speed: 5,
      bearing: 315,
      humidity: 42,
    })
  })
  it('rejects missing, out-of-range and unconfirmed directions and speeds', () => {
    for (const values of [{ wind_direction_10m: 370 }, { wind_direction_10m: null }, { wind_speed_10m: -1 }]) {
      expect(() => readWindModel({ current_units: units, current: { ...current, ...values } })).toThrow(/wind/)
    }
    expect(() => readWindModel({ current_units: { ...units, wind_direction_10m: 'radian' }, current })).toThrow(
      /direction/,
    )
    expect(
      readWindModel({ current_units: { ...units, relative_humidity_2m: 'fraction' }, current }).humidity,
    ).toBeNull()
  })
})

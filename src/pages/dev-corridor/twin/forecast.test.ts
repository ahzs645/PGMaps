import { readFileSync } from 'node:fs'
import { describe, expect, it } from 'vitest'
import { valueAt } from '@pgmaps/geo-toolkit/calculations/watch'
import { between, compare, falling, missWords, turning, weatherKeys } from './forecast'
import { isDrill, onRecord } from './model'
import { buildTwin, likelihoodAt, type TwinData } from './sites'
import { hoursFor, readingsAt } from './windows'

const read = (path: string) => JSON.parse(readFileSync(new URL(path, import.meta.url), 'utf8'))
const load = () =>
  ({
    shuswap: read('./data/shuswap.json'),
    coldwater: read('./data/coldwater.json'),
    shelley: read('./data/shelley.json'),
    study: read('../prince-george.json'),
    sample: read('../lidar-sample.json'),
    history: read('../fire-history.json'),
    structures: read('./data/structures.json'),
    robson: read('./data/robson.json'),
    land: read('./data/land.json'),
    storms: read('./data/storms.json'),
    forecast: read('./data/forecast.json'),
    images: {},
  }) as TwinData
const data = load()
const twin = buildTwin(data)
const total = (values: readonly number[]) => values.reduce((sum, value) => sum + value, 0)

describe('the archived forecast', () => {
  it('holds only runs that were out before the now they are used at', () => {
    for (const { id, now, stations } of twin.sites)
      for (const { forecast } of stations) {
        expect(forecast.out, id).toBeLessThan(now)
        expect(forecast.run, id).toBeLessThan(forecast.out)
        expect(now - forecast.run, id).toBeLessThan(24 * 3_600_000)
      }
    for (const [id, { best, runs }] of Object.entries(data.forecast)) {
      const now = twin.sites.find((site) => site.id === id)!.now
      expect(Date.parse(best.out), id).toBeLessThan(now)
      expect(Date.parse(runs.out), id).toBeLessThan(now)
    }
  })

  it('never has rain fall upwards', () => {
    for (const { best, runs } of Object.values(data.forecast))
      for (const rain of [
        ...Object.values(best.stations).map((station) => station.rain),
        ...Object.values(runs.stations).flatMap((station) => station.rain),
      ])
        expect(Math.min(...rain)).toBeGreaterThanOrEqual(0)
  })

  it('keeps the amount of rain when it is spread over the hours, and starts at now', () => {
    // Steps at -3, 0, 3 and 9 h: 5 mm fell before now, 6 mm in the next three hours and 12 in the six after.
    const hours = falling([-3, 0, 3, 9], [0, 5, 6, 12], 9)
    expect(hours).toHaveLength(9)
    expect(hours[0]).toEqual([1, 2])
    expect(total(hours.map(([, value]) => value))).toBeCloseTo(18)
    // Past the last step nothing is known to fall.
    expect(falling([0, 3], [0, 3], 6).slice(3)).toEqual([4, 5, 6].map((time) => [time, 0]))
  })

  it('goes straight between steps, and turns the wind the short way round', () => {
    expect(between([0, 3], [10, 16], 3).map(([, value]) => value)).toEqual([12, 14, 16])
    expect(turning([0, 2], [350, 10], 2).map(([, value]) => value)).toEqual([0, 10])
    expect(turning([0, 2], [10, 350], 2).map(([, value]) => value)).toEqual([0, 350])
  })
})

describe('stations', () => {
  it('hold the record up to now and the forecast after it', () => {
    for (const site of twin.sites)
      for (const station of site.stations) {
        for (const [time, value] of station.record.wind.filter(([time]) => time <= 0))
          expect(valueAt(station.wind, time)).toBe(value)
        const ahead = station.record.temp.filter(([time]) => time > 0)
        expect(ahead.some(([time, value]) => valueAt(station.temp, time) !== value)).toBe(true)
        for (const key of weatherKeys) expect(station[key].at(-1)![0]).toBeGreaterThanOrEqual(site.end - 1)
        // What has happened is the same in every run.
        for (const member of station.forecast.members)
          expect(member.rain.filter(([time]) => time <= 0)).toEqual(station.rain.filter(([time]) => time <= 0))
      }
  })

  it('give each run of the ensemble once to every model that takes weather, and 24 rates to the drills', () => {
    for (const site of twin.sites)
      for (const condition of site.conditions.filter((item) => !onRecord(item) && item.members.length)) {
        const runs = isDrill(condition) ? 24 : site.stations[0].forecast.spread.count
        expect(condition.members, condition.id).toHaveLength(runs)
      }
  })
})

describe('the outlooks', () => {
  it('do not move when what was recorded after now is changed', () => {
    const other = load()
    const spoil = (raw: { hours: (number | null)[][] }, now: number) => {
      for (const row of raw.hours) if (row[0]! * 60_000 > now) row.splice(1, 5, -20, 99, 90, 10, 30)
    }
    const nowOf = (id: string) => twin.sites.find((site) => site.id === id)!.now
    other.shuswap.weather.forEach((raw) => spoil(raw, nowOf('shuswap')))
    other.coldwater.weather.forEach((raw) => spoil(raw, nowOf('coldwater')))
    other.shelley.weather.forEach((raw) => spoil(raw, nowOf('shelley')))
    other.shelley.weather2024.forEach((raw) => spoil(raw, nowOf('shelley-2024')))
    spoil(other.robson['2025'], nowOf('mcbride'))
    spoil(other.robson['2021'], nowOf('mcbride-2021'))
    spoil(other.robson['2023'], nowOf('mcbride-2023'))
    // The gauge too: its mean for a day is known only when the day is over.
    const flows = other.coldwater.flow as [string, number][]
    for (const row of flows) if (row[0] >= '2021-11-14') row[1] *= 3
    const again = buildTwin(other)
    for (const [i, site] of twin.sites.entries())
      for (const [k, condition] of site.conditions.entries()) {
        const spoiled = again.sites[i].conditions[k]
        // How fast the bank goes is set on the flood that followed, and says so.
        if (condition.kind === 'erosion') continue
        expect(spoiled.series, condition.id).toEqual(condition.series)
        expect(likelihoodAt(spoiled, 0), condition.id).toBe(likelihoodAt(condition, 0))
      }
    for (const [i, site] of twin.sites.entries())
      expect(hoursFor(again.sites[i], 'drone')).toEqual(hoursFor(site, 'drone'))
  }, 20_000)

  it('judge future working hours by the forecast', () => {
    for (const site of twin.sites) {
      const [station] = site.stations
      for (const hour of [6, 20, 40])
        expect(readingsAt(site, hour).wind).toBe(Math.max(valueAt(station.wind, hour), valueAt(station.wind, hour + 1)))
    }
  })
})

describe('how far off it was', () => {
  it('is counted over the hours that both have', () => {
    for (const { stations } of twin.sites)
      for (const station of stations) {
        const { rain, rainHours, hours } = compare(station)
        const recorded = station.record.rain.filter(([time]) => time > 0 && time <= hours)
        expect(rainHours).toBe(recorded.length)
        expect(rain.recorded).toBeCloseTo(total(recorded.map(([, value]) => value)))
        const words = missWords(station)
        expect(words).toContain(station.name)
        expect(words).not.toMatch(/NaN|Infinity|undefined/)
        if (rainHours < hours) expect(words).toContain(`in the ${rainHours} h that have a reading`)
      }
  })
})

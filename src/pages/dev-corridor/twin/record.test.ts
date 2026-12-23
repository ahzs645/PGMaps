import { readFileSync } from 'node:fs'
import { describe, expect, it } from 'vitest'
import { equilibriumMoisture } from '@pgmaps/geo-toolkit/calculations/fire-spread'
import {
  isRoutine,
  recordOf,
  reportsAfter,
  spellDays,
  spellsAt,
  splitAt,
  stationDay,
  tally,
  tallyWords,
  whyNone,
  yearKind,
  type LimitRecord,
  type RecordData,
} from './record'
import { buildTwin, type TwinData } from './sites'

const read = (path: string) => JSON.parse(readFileSync(new URL(path, import.meta.url), 'utf8'))
const text = readFileSync(new URL('./data/record.json', import.meta.url), 'utf8')
const data = JSON.parse(text) as RecordData
const flow = data.records.find((item) => item.metric === 'flow')!
const rain = data.records.find((item) => item.metric === 'rain_24h')!

/** Four years: a full one, a gap, a part one, and the replay's own. */
const made: LimitRecord = {
  metric: 'flow',
  station: 'X',
  name: 'Made up',
  limits: { direction: 'above', high: 100, medium: 50 },
  from: '2000-01-01',
  to: '2003-12-31',
  apart: 7,
  years: [
    [2000, 366, 3, 1, 120],
    [2001, 0, 0, 0, null],
    [2002, 40, 0, 0, 10],
    [2003, 365, 4, 0, 60],
  ],
  listed: 'medium',
  spells: [
    ['2000-02-28', 3, 3, 120, 1],
    ['2003-05-01', 1, 1, 55, 0],
    ['2003-06-01', 3, 3, 60, 2],
  ],
}

describe('counting against a limit', () => {
  it('reads a spell from its first day, over a leap day', () => {
    expect(spellsAt(made, 'medium')![0]).toEqual({
      start: '2000-02-28',
      end: '2000-03-01',
      past: 3,
      peak: 120,
      peakDay: '2000-02-29',
    })
    expect(spellsAt(made, 'high')).toHaveLength(1)
    expect(spellsAt({ ...made, listed: 'high' }, 'medium')).toBeNull()
  })
  it('keeps a spell under way on the day with what came later', () => {
    const spells = spellsAt(made, 'medium')!
    expect(splitAt(spells, '2003-06-02').before).toHaveLength(2)
    expect(splitAt(spells, '2003-06-03').after).toHaveLength(1)
    expect(splitAt(spells, '2003-06-04').after).toHaveLength(0)
  })
  it('never counts a missing or a part year as a quiet one', () => {
    const item = tally(made, 'medium', '2003-05-15')
    expect(item).toMatchObject({ times: 2, years: 3, part: 2, missing: [2001], full: 1, passed: 1, daysAYear: 3 })
    expect([366, 329, 328, 1, 0].map((days) => yearKind([2001, days]))).toEqual([
      'full',
      'full',
      'part',
      'part',
      'none',
    ])
  })
  it('says it plainly', () => {
    expect(tallyWords(tally(made, 'medium', '2003-05-15'))).toBe(
      'Passed 2 times in 3 years with readings, last in May 2003.',
    )
    expect(tallyWords(tally({ ...made, spells: [] }, 'high', '2003-05-15'))).toBe(
      'Not passed before this replay in 3 years with readings.',
    )
    expect(spellDays({ start: '2000-02-28', end: '2000-03-01' })).toBe('Feb 28 to Mar 1, 2000')
    expect(spellDays({ start: '2013-05-12', end: '2013-05-13' })).toBe('May 12 to 13, 2013')
    expect(spellDays({ start: '1999-12-31', end: '2000-01-01' })).toBe('Dec 31, 1999 to Jan 1, 2000')
  })
  it('ties a report to one spell only, and to none long after', () => {
    const spells = spellsAt(made, 'medium')!
    const incidents = [
      ['a', '2003-05-20'],
      ['b', '2003-06-01'],
      ['c', '2003-07-03'],
      ['d', '2003-07-04'],
    ] as [string, string][]
    expect(spells.map((spell) => reportsAfter(spell, spells, incidents))).toEqual([0, 1, 2])
  })
  it('keeps the station day on standard time', () => {
    expect(stationDay(Date.UTC(2021, 10, 14, 7, 59))).toBe('2021-11-13')
    expect(stationDay(Date.UTC(2021, 6, 14, 8))).toBe('2021-07-14')
  })
})

describe('the record on file', () => {
  const twin = buildTwin({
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
    record: data,
  } as unknown as TwinData)
  const pairs = twin.sites.flatMap((site) =>
    site.conditions.map((condition) => ({ site, condition, match: recordOf(twin.record.records, site, condition) })),
  )

  it('holds the same limits as the page, so build it again when one changes', () => {
    const held = pairs.filter(({ match }) => match && !match.cause)
    expect(new Set(held.map(({ match }) => match!.record)).size).toBe(data.records.length)
    for (const { condition, match } of held) {
      const { direction, high, medium } = condition.rule
      expect([condition.id, direction]).toEqual([condition.id, match!.record.limits.direction])
      expect(high).toBeCloseTo(match!.record.limits.high, 1)
      expect(medium).toBeCloseTo(match!.record.limits.medium, 1)
    }
  })
  it('gives every condition a record, a reason for none, or nothing at all', () => {
    for (const { condition, match } of pairs)
      if (condition.metric.startsWith('simulated_')) expect([match, whyNone(condition)]).toEqual([null, undefined])
    expect(pairs.filter(({ match }) => match?.cause).length).toBeGreaterThan(0)
  })
  it('adds up: spells against the days of each year, and in order', () => {
    expect(text.length).toBeLessThan(40_000)
    for (const record of data.records) {
      const days = record.years.reduce((sum, year) => sum + year[record.listed === 'high' ? 3 : 2], 0)
      expect(record.spells.reduce((sum, spell) => sum + spell[2], 0)).toBe(days)
      const spells = spellsAt(record, record.listed)!
      for (const [i, spell] of spells.entries()) {
        const gap = i ? (Date.parse(spell.start) - Date.parse(spells[i - 1].end)) / 86_400_000 : Infinity
        expect(gap).toBeGreaterThan(record.apart)
      }
      const years = record.years.map(([year]) => year)
      expect(years).toEqual(years.map((_, i) => years[0] + i))
    }
  })
  it("holds the river's record: 166 is a moment, and no day before the replay averaged it", () => {
    const highest = flow.moments!.reduce((a, b) => (b[1] > a[1] ? b : a))
    expect(highest).toEqual(['1995-11-29', 166])
    expect(tally(flow, 'high', '2021-11-14').times).toBe(0)
    expect(tally(flow, 'medium', '2021-11-14')).toMatchObject({ times: 16, missing: [] })
    expect(spellsAt(flow, 'high')!.map(({ peakDay }) => peakDay)).toEqual(['2021-11-15'])
  })
  it('counts rain as rare and Kamloops wind as routine', () => {
    expect(isRoutine(tally(rain, 'high', '2021-11-14'))).toBe(false)
    const wind = data.records.find((item) => item.metric === 'wind' && item.name.startsWith('Kamloops'))!
    expect(isRoutine(tally(wind, 'high', '2023-08-17'))).toBe(true)
    for (const day of Object.keys(rain.followed!)) expect(rain.spells.some(([start]) => start === day)).toBe(true)
  })
  it('uses the formula the page uses for dry fuel', () => {
    // The script's own sum at 30 °C and 20% humidity.
    const script = 0.942 * 20 ** 0.679 + 11 * Math.exp(-8) + 0.18 * (21.1 - 30) * (1 - Math.exp(-2.3))
    expect(equilibriumMoisture(30, 20)).toBeCloseTo(script, 6)
  })
})

import { describe, expect, it } from 'vitest'
import type { Restaurant } from '@/maps/foodmap/types'
import { TIMELINES } from './catalogue'
import { droughtReports, fullestLatestYear, inspectionsIn, monthlyRecord, yearOfRecords } from './data'
import { photosOf } from './useWayback'

const place = (name: string, visits: [date: string, critical: number][], latitude: number | null = 53.9) =>
  ({
    name,
    latitude,
    longitude: -122.7,
    inspections: visits.map(([date, critical_violations_count]) => ({
      date: date,
      critical_violations_count,
      hazard_rating: 'Low',
    })),
  }) as unknown as Restaurant

describe('the inspection record', () => {
  const places = [
    place('Alder', [
      ['30-Nov-2023', 1],
      ['03-Feb-2024', 2],
      ['03-Feb-2024', 0],
    ]),
    place('Birch', [['03-Feb-2024', 4]]),
    place('Nowhere', [['01-Jan-2020', 9]], null),
  ]
  const record = monthlyRecord(places)!

  it('counts every month from the first to the last, leaving out places without a location', () => {
    expect([record.firstYear, record.firstMonth]).toEqual([2023, 10])
    expect(record.inspections).toEqual([1, 0, 0, 3])
    expect(record.critical).toEqual([1, 0, 0, 6])
  })
  it('gives a window at a place as one difference', () => {
    const { before, season } = record.places[0]
    expect(before).toEqual([0, 1, 1, 1, 3])
    expect(before[4] - before[1]).toBe(2)
    expect(season[1]).toBe(2)
  })
  it('groups a year by day', () => {
    const year = yearOfRecords(2024, inspectionsIn(places, 2024))
    expect(year.daysInYear).toBe(366)
    expect(year.items.map(({ name }) => name)).toEqual(['Alder', 'Alder', 'Birch'])
    expect(year.days).toEqual([{ month: 1, day: 3, dayOfYear: 33, first: 0, count: 3, opensMonth: true }])
  })
  it('opens on the latest year with something in every month', () => {
    const inspections = Array<number>(30).fill(1)
    expect(fullestLatestYear({ firstYear: 2022, firstMonth: 0, inspections, critical: [], places: [] })).toBe(2023)
    inspections[14] = 0
    expect(fullestLatestYear({ firstYear: 2022, firstMonth: 0, inspections, critical: [], places: [] })).toBe(2022)
  })
})

describe('drought reports', () => {
  const entry = (basinId: string, startDate: string, endDate: string, droughtLevel: number | null) =>
    ({ basinId, startDate, endDate, droughtLevel }) as Parameters<typeof droughtReports>[0][number]

  it('carries each basin’s level in force, the later one where two overlap', () => {
    const reports = droughtReports([
      entry('a', '2024-06-01', '2024-06-14', 2),
      entry('a', '2024-06-08', '2024-06-14', 4),
      entry('b', '2024-06-01', '2024-06-14', 3),
      entry('b', '2024-06-20', '2024-06-27', null),
    ])
    expect(reports).toEqual([
      { date: '2024-06-01', levels: { a: 2, b: 3 }, dry: 1 },
      { date: '2024-06-08', levels: { a: 4, b: 3 }, dry: 2 },
      { date: '2024-06-20', levels: { b: null }, dry: 0 },
    ])
  })
})

it('lists one photo a capture date, oldest first, under the first release that showed it', () => {
  const capture = (date: string) => ({ date, provider: 'City', resolutionM: null }) as never
  expect(
    photosOf([
      { release: '1', capture: capture('2019-05-01') },
      { release: '2', capture: capture('2016-07-01') },
      { release: '3', capture: capture('2019-05-01') },
      { release: '4', capture: null },
    ]).map(({ release, date }) => [release, date]),
  ).toEqual([
    ['2', '2016-07-01'],
    ['1', '2019-05-01'],
  ])
})

it('gives every timeline its own ID and a demo that ends with the pointer up', () => {
  expect(new Set(TIMELINES.map(({ id }) => id)).size).toBe(17)
  for (const { demo } of TIMELINES) expect(demo.at(-1)![3]).toBeFalsy()
})

import { expect, it, describe } from 'vitest'
import { countTimeline, MAP_TIMELINES, timelineBuckets, timelineSpan, TO_DATE } from '@/lib/mapApps/mapTimelines'
import type { ColourChoice } from '@/lib/mapApps/colours'
import type { Place } from '@/lib/mapApps/places'
import type { CanueV2Catalog } from '@/maps/pgdata/canueV2'
import { waterSamples } from '@/maps/pgdata/water/records'
import { canuePeriods, nearestPeriod } from '../src/maps/useCanueTimeline'
import { droughtYear, shortMoney } from '../src/maps/useMapDates'
import { readSampleDays, sampledIn } from '../src/maps/water'
import {
  axisTicks,
  bucketAt,
  dialIndex,
  DIAL_PITCH,
  gridIndex,
  gridPlace,
  gripAt,
  offeredWindows,
  timelineStyle,
  tickLabel,
  timelineStyles,
  windowFrom,
} from '../src/maps/timelineLayout'

const months = timelineBuckets('month', { from: '2010-04-01', to: '2024-03-31' })
const place = (facts: Place['facts'], title = 'Place'): Place => ({ title, layer: 'Layer', detail: [], facts })

describe('the scrubbers', () => {
  it('reach every date, and only those in the record', () => {
    expect([bucketAt(-5, 100, 10), bucketAt(55, 100, 10), bucketAt(140, 100, 10)]).toEqual([0, 5, 9])
    expect([dialIndex(-40, 20), dialIndex(3 * DIAL_PITCH + 4, 20), dialIndex(9999, 20)]).toEqual([0, 3, 19])
    for (const index of [0, 8, 9, months.length - 1]) {
      const { row, column } = gridPlace(months, index)
      expect(gridIndex(months, row, column)).toBe(index)
      expect(months[index].start.getMonth()).toBe(column)
    }
    // January 2010 and April 2024 are outside the record.
    expect(gridIndex(months, 0, 0)).toBeUndefined()
    expect(gridIndex(months, 14, 3)).toBeUndefined()
  })
  it('offers the styles that suit a record, and falls back from one that does not', () => {
    expect(timelineStyles('year', 5)).toEqual(['bars'])
    expect(timelineStyles('week', 24)).toEqual(['bars', 'dial'])
    expect(timelineStyles('month', 168)).toEqual(['bars', 'dial', 'years'])
    expect(timelineStyle('years', 'year', 20, 340)).toBe('bars')
    expect(timelineStyle(undefined, 'month', 168, 340)).toBe('dial')
    expect(timelineStyle('bars', 'month', 168, 340)).toBe('bars')
  })
  it('resizes the window from its start to a choice the map has', () => {
    const { windows } = MAP_TIMELINES.food
    expect(gripAt({ start: 100, end: 102 }, 3, 340, 168)).toBeUndefined()
    expect(gripAt({ start: 0, end: 102 }, TO_DATE, 340, 168)).toBeUndefined()
    expect(gripAt({ start: 10, end: 34 }, 24, 340, 34)).toBe(100)
    expect(windowFrom(90, 100, windows)).toBe(12)
    expect(windowFrom(120, 100, windows)).toBe(3)
    expect(offeredWindows(MAP_TIMELINES.icbc.windows, 5, 1).map(({ value }) => value)).toEqual([1, 2, TO_DATE])
  })
  it('leaves the year out of the months of a single year', () => {
    const weeks = timelineBuckets('week', { from: '2023-06-01', to: '2023-08-31' })
    const july = weeks.findIndex((week) => week.start.getMonth() === 6)
    expect(tickLabel(weeks, july)).toBe('Jul')
    const longer = timelineBuckets('week', { from: '2022-06-01', to: '2023-08-31' })
    expect(
      tickLabel(
        longer,
        longer.findIndex((week) => week.start.getMonth() === 6),
      ),
    ).toBe('Jul 2022')
  })
  it('labels round years where every year would not fit', () => {
    const years = (pitch: number) => axisTicks(months, pitch).map((i) => months[i].start.getFullYear())
    expect(years(14)).toEqual(Array.from({ length: 14 }, (_, i) => 2011 + i))
    expect(years(2)).toEqual([2012, 2014, 2016, 2018, 2020, 2022, 2024])
  })
})

describe('maps dated on demand', () => {
  it('finds the facilities sampled in a window, by id and then by name, and counts every sample', async () => {
    const files: Record<string, unknown> = {
      bacteriological: [
        { facility_id: 'a', facility_name: 'Alpha', samples: [{ date: '2023-01-10' }, { date: '2024-02-03' }] },
        { facility_id: 'gone', facility_name: 'BETA', samples: [{ date: '2024-02-20' }] },
      ],
      chemical: [
        {
          facility_id: 'gone',
          facility_name: 'Nowhere',
          chemical_result_packages: [{ date: '2024-03-01', results: [{}] }],
        },
      ],
    }
    const site = (id: string, name: string) =>
      place({ water: { id, name, city: '', unique: true, type: 'Unknown' } }, name)
    const places = [site('a', 'Alpha'), site('b', 'Beta')]
    const json = async (url: string) => files[url.includes('chemical') ? 'chemical' : 'bacteriological']
    const read = await readSampleDays({ json: json as never, signal: new AbortController().signal }, places)
    const names = (day: string, size: number) =>
      sampledIn(places, read, timelineSpan('month', day, size)).map((p) => p.title)
    expect(names('2024-02-01', 1)).toEqual(['Alpha', 'Beta'])
    expect(names('2024-03-01', 1)).toEqual([])
    expect(names('2023-12-01', 12)).toEqual(['Alpha'])
    const rows = [
      ...waterSamples(files.bacteriological, 'bacteriological'),
      ...waterSamples(files.chemical, 'chemical'),
    ]
    expect([...read.counts.values()].reduce((n, count) => n + count, 0)).toBe(rows.length)
  })
  it('covers one drought year, the one asked for where it has reports', () => {
    const basins = [
      place({
        drought: [
          ['2022-07-01', 1, '2022-07-07'],
          ['2024-05-02', 2, '2024-05-09'],
        ],
      }),
      place({ drought: [['2024-10-28', 3, '2024-11-01']] }),
    ]
    expect(droughtYear(basins, '2024')).toMatchObject({
      year: '2024',
      years: ['2024', '2022'],
      range: { from: '2024-05-02', to: '2024-11-01' },
    })
    expect(droughtYear(basins, '2022')!.reports).toHaveLength(1)
    expect(droughtYear([], '2024')).toBeUndefined()
    const counts = countTimeline('week', droughtYear(basins, '2024')!.reports, ([start]) => start)
    expect([...counts.values()]).toEqual([1, 1])
  })
  it('follows the CANUE measure on the map and shows the nearest year published', () => {
    const variable = (year: number) => 'pm25_' + String(year).slice(2) + '_01'
    const catalog = {
      gridKm: 1,
      families: [
        {
          id: 'air-quality',
          label: 'Air',
          layers: [2010, 2011, 2015].map((year) => ({
            year,
            pmtiles: { url: 'x' + year },
            layer: 'grid',
            variables: [{ property: 'p__' + variable(year), dataset: 'p', variable: variable(year) }],
          })),
        },
      ],
    } as unknown as CanueV2Catalog
    const choice = { kind: 'canueData', family: 'air-quality', year: 2011, property: 'p__' + variable(2011) }
    const found = canuePeriods(catalog, choice as ColourChoice)
    expect(found?.periods.map((p) => p.year)).toEqual([2010, 2011, 2015])
    expect(found?.monthly).toBe(false)
    expect(nearestPeriod(found!.periods, '2014-01-01').year).toBe(2015)
    expect(nearestPeriod(found!.periods, '2012-01-01').year).toBe(2011)
  })
  it('writes assessed values the way a small panel can hold', () => {
    expect([shortMoney(412_345), shortMoney(1_234_567)]).toEqual(['$412K', '$1.23M'])
  })
})

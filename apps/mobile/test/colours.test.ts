import { describe, expect, it } from 'vitest'
import { defaultChoice, mapColours, stationKey, inspectionCounts } from '@/lib/mapApps/colours'
import { canueSeries } from '@/lib/mapApps/insights'
import { featuresFor, point, type Place } from '@/lib/mapApps/places'

const place: Place = { title: 'Centre', layer: 'Areas', detail: [], geometry: point(-122.75, 53.913) }
describe('chart selections on the map', () => {
  it('targets real layers and keeps colours stable when the first layer is hidden', () => {
    const rows = ['Food', 'Parks', 'Trails', 'Other'].map((layer) => ({ ...place, layer }))
    const all = mapColours('explorer', rows)
    expect(all.bins.map((bin) => bin.layer)).toEqual(rows.map((p) => p.layer))
    expect(mapColours('explorer', rows.slice(1), undefined, rows).bins).toEqual(all.bins.slice(1))
    expect(mapColours('food', rows.slice(0, 1), { kind: 'hazard' }).bins.every((bin) => !bin.layer)).toBe(true)
  })
  it('uses exactly the legend colours in a paint update, retaining row numbers and missing values', () => {
    const rows = [0, 250, 400, 550, 750, 1200, null].map((v, i) => ({
      ...place,
      facts: { census: [v, 300 - i], ages: [i, 25, 31] },
    }))
    const data = featuresFor(rows)
    const residents = mapColours('census', rows, defaultChoice('census', rows))
    // Web and Field divide the observed range into five equal intervals.
    expect(residents.bins.map((b) => b.count)).toEqual([1, 2, 1, 1, 1, 1])
    expect(residents.ends).toEqual(['0', '1,200'])
    expect(residents.describe(rows[0])).toBe('0')
    expect(residents.describe(rows[6])).toBe('No reading')
    const paint = residents.paint
    if (typeof paint === 'string') throw Error('Expected row-based paint')
    expect(paint.slice(0, 2)).toEqual(['match', ['to-string', ['get', 'row']]])
    for (const { properties } of data.features) {
      const row = properties!.row
      let color = paint.at(-1)
      for (let i = 2; i < paint.length - 1; i += 2) {
        const group = paint[i]
        if (Array.isArray(group) && (group as string[]).includes(String(row))) color = paint[i + 1]
      }
      expect(color).toEqual(residents.keys[row].color)
    }
    const age = mapColours('census', rows, { kind: 'census', ages: true, index: 2 })
    expect(age.title).toBe('Ages 65+')
    expect(age.paint).toBe(age.keys[0].color)
    expect(featuresFor(rows)).toEqual(data)
  })
  it('keeps local CANUE bands stable when filtering a month and shows the selected unit', () => {
    const rows = Array.from({ length: 10 }, (_, i) => ({
      ...place,
      facts: { air: canueSeries({ aqfpm_01__pm25_jan_23: 16 + i / 100, aqozn_mn__o3_mn_feb_23: 0 }) },
    }))
    const choice = defaultChoice('canue', rows)
    const full = mapColours('canue', rows, choice)
    expect(full.bins.map((b) => b.count)).toEqual([2, 2, 2, 2, 2])
    expect(mapColours('canue', rows.slice(5), choice, rows).keys[0].color).toBe(full.keys[5].color)
    const ozone = mapColours('canue', rows, { kind: 'canue', series: 2, index: 1 })
    expect(ozone.subtitle).toBe('Feb 2023 · ppb')
    expect(ozone.describe(rows[0])).toBe('0 ppb')
    expect(ozone.bins).toHaveLength(1)
  })
  it('can keep the same CANUE breaks for the whole year', () => {
    const rows = Array.from({ length: 20 }, (_, i) => ({
      ...place,
      facts: { air: canueSeries({ aqfpm_01__pm25_jan_23: i, aqfpm_01__pm25_feb_23: i + 30 }) },
    }))
    const scale = (index: number) => mapColours('canue', rows, { kind: 'canue', series: 0, index, fixed: true })
    expect(scale(0).ends).toEqual(scale(1).ends)
    expect(scale(0).bins.map((b) => b.label)).toEqual(scale(1).bins.map((b) => b.label))
    expect(scale(0).paint).not.toEqual(scale(1).paint)
  })
  it('distinguishes trail segments of the same name by their start point', () => {
    const trails: Place[] = [1, 2].map((n) => ({
      ...place,
      layer: 'Trails',
      geometry: {
        type: 'LineString',
        coordinates: [
          [n, 54],
          [n + 1, 54],
        ],
      },
    }))
    const key = mapColours('parks', trails, {
      kind: 'trail',
      name: place.title,
      start: [2, 54],
      lng: 2,
      lat: 54,
      meters: 0,
      elevation: 420,
    })
    expect(key.keys.map((b) => b.label)).toEqual(['Other trails', 'Selected trail'])
    expect(key.subtitle).toContain('420 m')
  })
  it('joins drought by exact date, ignores unpublished values and keeps level zero', () => {
    const rows: Place[] = [
      {
        ...place,
        facts: {
          drought: [
            ['2026-08-02', null],
            ['2026-08-01', 0],
          ],
        },
      },
      { ...place, facts: { drought: [['2026-07-01', 2]] } },
    ]
    const levels = mapColours('drought', rows, { kind: 'drought', date: '2026-08-01' })
    expect(levels.subtitle).toBe('2026-08-01')
    expect(levels.keys.map((b) => b.label)).toEqual(['Level 0', 'No report'])
    expect(levels.keys[1].color).toBe('rgba(0, 0, 0, 0)')
    expect(defaultChoice('drought', rows)).toMatchObject({ annual: true, date: '2026-08-02' })
  })
  it('opens at the annual peak with web colours, preserving explicit non-reporting codes', () => {
    const rows: Place[] = [
      {
        ...place,
        facts: {
          drought: [
            ['2025-01-02', 5],
            ['2025-02-01', 2],
            ['2026-01-15', 1],
          ],
        },
      },
      { ...place, facts: { drought: [['2025-02-01', null]] } },
      { ...place, facts: { drought: [['2025-01-02', 0]] } },
      { ...place, facts: { drought: [] } },
    ]
    const annual = mapColours('drought', rows, defaultChoice('drought', rows))
    expect(annual.subtitle).toBe('2025 · Highest level')
    expect(rows.map((p) => annual.measurement?.(p))).toEqual([5, null, 0, undefined])
    expect(annual.keys.map((b) => b.color)).toEqual(['#7b0d0d', '#8a8f98', '#e7f0bd', 'rgba(0, 0, 0, 0)'])
    expect(annual.bins.filter((b) => !b.noData)).toHaveLength(6)
    expect(mapColours('drought', rows, { kind: 'drought', date: '2025-02-01' }).measurement?.(rows[0])).toBe(2)
  })
  it('uses the charted network and station, never another snapshot from the same identifier', () => {
    const rows = ['FEM', 'PA'].map((network) => ({ ...place, facts: { station: { network, id: '1', pm25: 45 } } }))
    const live = mapColours('air', rows, { kind: 'air', date: '2026-01-01', readings: { [stationKey(rows[0])]: 0 } })
    expect(live.keys.map((b) => b.label)).toEqual(['< 5', 'No reading'])
    expect(mapColours('air', rows).describe(rows[1])).toBe('45 µg/m³')
  })
  it('treats a missing violation count as unknown and handles category plus inclusive dates', () => {
    const food = {
      ...place,
      facts: { inspections: [{ date: '2026-01-02', rating: 'Low', critical: 0, other: null, findings: [] }] },
    }
    expect(inspectionCounts(food)).toEqual([1, 0, null])
    expect(mapColours('food', [food], { kind: 'food', index: 2 }).keys[0].label).toBe('No reading')
    const rows = ['A', 'B', 'A'].map((title, i) => ({ ...place, title, facts: { day: '2026-01-0' + (i + 1) } }))
    expect(
      mapColours('crime', rows, { kind: 'crime', from: '2026-01-02', to: '2026-01-03', category: 'A' }).bins.map(
        (b) => b.count,
      ),
    ).toEqual([1, 2])
  })
  it('applies the charger legend to static points without changing other layers', () => {
    const sites = [
      [1, 2],
      [1, 0],
      [0, 1],
      [0, 0],
    ].map(([fast, level2]) => ({ ...place, facts: { charger: { fast, level2, connectors: [] } } }))
    const c = mapColours('ev', sites)
    expect(c.bins.map((b) => b.count)).toEqual([1, 1, 1, 1])
    expect(featuresFor(sites, c.keys).features.map((f) => f.properties!.color)).toEqual(c.keys.map((b) => b.color))
  })
})

describe('same Food Safety default as the web timeline', () => {
  const row = (date: string, count: number): Place => ({
    ...place,
    layer: 'Food',
    facts: {
      inspections: [{ date, critical: null, other: null, rating: 'Low', findings: Array(count).fill('finding') }],
    },
  })
  const records = [
    row('01-May-2025', 0),
    row('May 2, 2025', 2),
    row('February 28, 2026', 3),
    row('30-Apr-2026', 6),
    row('30-Apr-2025', 8),
  ]
  it('uses the last 12 recorded months and distinguishes no inspection from zero violations', () => {
    const map = mapColours('food', records)
    expect(map.subtitle).toBe('May 2025 – Apr 2026')
    expect(map.keys.map((k) => k.label)).toEqual([
      '0 violations',
      '1-2 violations',
      '3-5 violations',
      '6+ violations',
      'Not inspected',
    ])
    expect(map.bins.map((b) => b.count)).toEqual([1, 1, 1, 1, 1])
    expect(mapColours('food', [records[4]], undefined, records).keys[0].label).toBe('Not inspected')
  })
  it('preserves hazard ratings and inspection-chart totals as separate modes', () => {
    expect(mapColours('food', records, { kind: 'hazard' }).title).toBe('Hazard rating')
    expect(mapColours('food', records, { kind: 'food', index: 1 }).title).toBe('Critical violations')
    expect(mapColours('food', [place]).title).toBe('Hazard rating')
    expect(mapColours('food', records, undefined, records, true).keys[3].color).toBe('#ec5d5e')
  })
})

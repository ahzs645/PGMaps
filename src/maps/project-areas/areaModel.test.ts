import type { FeatureCollection } from 'geojson'
import { describe, expect, it } from 'vitest'

import type { AreaExplorerLevelDef } from '@/lib/projectAreaExplorer'

import {
  AREA_ID,
  areaRows,
  cardValue,
  classCounts,
  displayCollection,
  drilledRows,
  fillTemplate,
  filterAreaRows,
  formatValue,
  isHatched,
  OTHER_CLASS,
  sortAreaRows,
  summaryFigure,
  summaryShare,
} from './areaModel'

const colour = {
  id: 'band',
  label: 'Coverage',
  property: 'band',
  classes: [
    { value: 'None', label: 'None', color: '#eeeeee' },
    { value: 'All', label: 'All', color: '#111111' },
  ],
  otherColor: '#999999',
}

const level: AreaExplorerLevelDef = {
  id: 'areas',
  label: 'Areas',
  singular: 'area',
  plural: 'areas',
  data: '/data/areas.geojson',
  idProperty: 'id',
  nameProperty: 'name',
  colourBy: [colour],
  fields: [],
  summary: [],
  search: { placeholder: '', properties: ['team', 'surveys'] },
  filters: [],
  sort: { property: 'pct', direction: 'desc' },
  lists: [],
  links: [],
}

const box = (x: number) => ({
  type: 'Polygon' as const,
  coordinates: [
    [
      [x, 50],
      [x + 1, 50],
      [x + 1, 51],
      [x, 51],
      [x, 50],
    ],
  ],
})

const collection: FeatureCollection = {
  type: 'FeatureCollection',
  features: [
    {
      type: 'Feature',
      geometry: box(0),
      properties: {
        id: 1,
        name: 'Peace - Liard',
        team: 'Fort St. John',
        band: 'All',
        pct: 100,
        area_ha: 300,
        pc_ha: 300,
        surveys: [{ year: 2024, project: 'LidarBC Program' }],
      },
    },
    {
      type: 'Feature',
      geometry: box(2),
      properties: { id: 2, name: 'Eaglet', team: 'Prince George', band: 'None', pct: 0, area_ha: 100, pc_ha: 0 },
    },
    {
      type: 'Feature',
      geometry: box(4),
      properties: { id: 3, name: 'Odd', team: 'Prince George', band: 'Strange', pct: null, area_ha: 100, pc_ha: 0 },
    },
    // A repeated id keeps the first.
    { type: 'Feature', geometry: box(6), properties: { id: 1, name: 'Again' } },
    // No geometry, no row.
    { type: 'Feature', geometry: null as never, properties: { id: 4, name: 'Empty' } },
  ],
}

const rows = areaRows(collection, level)
const none = { query: '', filters: {}, hidden: new Set<string>(), colour }

describe('area explorer rows', () => {
  it('keeps one row per id with a polygon, ids as strings', () => {
    expect(rows.map((r) => [r.id, r.name])).toEqual([
      ['1', 'Peace - Liard'],
      ['2', 'Eaglet'],
      ['3', 'Odd'],
    ])
    expect(rows[0].bounds).toEqual([0, 50, 1, 51])
    expect(rows[0].centre).toEqual([0.5, 50.5])
  })

  it('searches folded words across the name and searched fields, flights included', () => {
    const names = (query: string) => filterAreaRows(rows, level, { ...none, query }).map((r) => r.name)
    expect(names('peace liard')).toEqual(['Peace - Liard'])
    expect(names('prince george')).toEqual(['Eaglet', 'Odd'])
    expect(names('2024 lidarbc')).toEqual(['Peace - Liard'])
    expect(names('nowhere')).toEqual([])
  })

  it('filters, hides classes (and the rest) and drills', () => {
    const shown = (state: Partial<typeof none> & { drill?: { property: string; value: string } }) =>
      filterAreaRows(rows, level, { ...none, ...state }).map((r) => r.id)
    expect(shown({ filters: { team: 'Prince George' } })).toEqual(['2', '3'])
    expect(shown({ filters: { team: null } })).toEqual(['1', '2', '3'])
    expect(shown({ hidden: new Set(['None']) })).toEqual(['1', '3'])
    expect(shown({ hidden: new Set([OTHER_CLASS]) })).toEqual(['1', '2'])
    expect(shown({ drill: { property: 'team', value: 'Fort St. John' } })).toEqual(['1'])
  })

  it('counts classes and the rest', () => {
    expect([...classCounts(rows, colour)]).toEqual([
      ['All', 1],
      ['None', 1],
      [OTHER_CLASS, 1],
    ])
  })

  it('hatches a row only when every field reaches its minimum', () => {
    const hatched = (where: Array<{ property: string; min: number }>) =>
      rows.filter((r) => isHatched(r, { label: 'Both', color: '#f59e0b', where })).map((r) => r.id)
    expect(hatched([{ property: 'area_ha', min: 100 }])).toEqual(['1', '2', '3'])
    expect(
      hatched([
        { property: 'area_ha', min: 100 },
        { property: 'pct', min: 0.1 },
      ]),
    ).toEqual(['1'])
    // A missing or text value is never a match, even for a minimum of zero.
    expect(hatched([{ property: 'pct', min: 0 }])).toEqual(['1', '2'])
    expect(hatched([{ property: 'name', min: 0 }])).toEqual([])
  })

  it('sorts by the field, missing values last', () => {
    expect(sortAreaRows(rows, { property: 'pct', direction: 'desc' }).map((r) => r.id)).toEqual(['1', '2', '3'])
    expect(sortAreaRows(rows, { property: 'pct', direction: 'asc' }).map((r) => r.id)).toEqual(['2', '1', '3'])
  })

  it('rounds half-hectare totals consistently after sorting decimal areas', () => {
    const areas = Array.from({ length: 15 }, () => ({ ...rows[0], properties: { area_ha: 0.1 } }))
    areas.push({ ...rows[0], properties: { area_ha: 10013429 } })
    for (const order of [areas, areas.slice().reverse()]) {
      expect(summaryFigure(order, { metric: 'sum', label: '', property: 'area_ha', format: 'hectares' })).toBe(
        '10,013,431 ha',
      )
    }
  })

  it('sums and takes a ratio of sums over the rows shown', () => {
    expect(summaryFigure(rows, { metric: 'count', label: '' })).toBe('3')
    expect(summaryFigure(rows, { metric: 'sum', label: '', property: 'area_ha', format: 'hectares' })).toBe('500 ha')
    expect(summaryFigure(rows, { metric: 'ratio', label: '', numerator: 'pc_ha', denominator: 'area_ha' })).toBe(
      '60.0%',
    )
    expect(summaryFigure([], { metric: 'ratio', label: '', numerator: 'pc_ha', denominator: 'area_ha' })).toBe('–')
  })

  it('gives a share as a number for its bar', () => {
    const share = { metric: 'ratio', label: '', numerator: 'pc_ha', denominator: 'area_ha' } as const
    expect(summaryShare(rows, share)).toBe(60)
    expect(summaryShare([], share)).toBeNull()
  })

  it('never reads a field no row holds as zero', () => {
    const share = { metric: 'ratio', label: '', numerator: 'flown_ha', denominator: 'area_ha' } as const
    expect(summaryShare(rows, share)).toBeNull()
    expect(summaryFigure(rows, share)).toBe('–')
    expect(summaryFigure(rows, { metric: 'sum', label: '', property: 'flown_ha', format: 'hectares' })).toBe('–')
    // A field held as zero is a real zero, and no rows add up to nothing.
    expect(summaryFigure(rows.slice(1), { ...share, numerator: 'pc_ha' })).toBe('0.0%')
    expect(summaryFigure([], { metric: 'sum', label: '', property: 'area_ha', format: 'hectares' })).toBe('0 ha')
  })

  it('formats values as the card and table print them', () => {
    expect(formatValue(45.234, 'percent')).toBe('45.2%')
    expect(formatValue(16812.4, 'hectares')).toBe('16,812 ha')
    expect(formatValue([2019, 2020], 'years')).toBe('2019, 2020')
    expect(formatValue(null, 'percent')).toBe('')
  })

  it('fills a template from the first scope holding each key, encoded in a link', () => {
    const flight = { year: 2020, project: 'BCTS TPG-TKA' }
    const row = { oa_id: 76, name: 'Lois & Co' }
    expect(fillTemplate('?id={oa_id}&name={name}&survey={year}%7C{project}', [flight, row], { encode: true })).toBe(
      '?id=76&name=Lois%20%26%20Co&survey=2020%7CBCTS%20TPG-TKA',
    )
    expect(fillTemplate('{year} · {missing}', [flight], { encode: false })).toBe('2020 · ')
  })

  it('groups thousands only where a template asks', () => {
    const flight = { year: 2024, tiles: 2067 }
    expect(fillTemplate('{year} · {tiles|number} tiles', [flight], { encode: false })).toBe('2024 · 2,067 tiles')
    expect(fillTemplate('{missing|number}', [flight], { encode: false })).toBe('')
  })

  it('prints a count with its total on the card', () => {
    const field = { property: 'pct', label: '', format: 'number', table: true, card: true } as const
    expect(cardValue(rows[0], { ...field, of: 'area_ha' })).toBe('100 of 300')
    expect(cardValue(rows[0], { ...field, of: 'missing' })).toBe('100')
    expect(cardValue(rows[2], { ...field, of: 'area_ha' })).toBe('')
  })

  it("finds another level's areas inside one", () => {
    const area = { ...rows[0], properties: { code: 'Prince George' } }
    const drill = { level: 'areas', property: 'team', value: 'code', label: '' }
    expect(drilledRows(rows, drill, area).map((r) => r.id)).toEqual(['2', '3'])
  })

  it('draws a copy keyed by a string id with the colouring fields only', () => {
    const drawn = displayCollection(collection, level)
    expect(drawn.features).toHaveLength(3)
    expect(drawn.features[0].properties).toEqual({ [AREA_ID]: '1', band: 'All' })
  })
})

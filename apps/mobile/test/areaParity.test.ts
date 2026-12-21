import { readFileSync } from 'node:fs'
import { expect, it, describe } from 'vitest'
import { getChoroplethColor } from '@pgmaps/geo-toolkit/map/map-styles'
import { mapColours, defaultChoice } from '@/lib/mapApps/colours'
import { resultTable } from '@/lib/mapApps/resultTable'
import { validRange, reportWindow } from '@/lib/mapApps/reportRange'
import type { Place } from '@/lib/mapApps/places'
import { CENSUS_CATALOG_URL, categoryPath, filterVariables, getVariableValues } from '@/maps/census/variables'
import type { CensusCatalog, CensusCategoryData } from '@/maps/census/types'
import { droughtRange, writeDroughtRange, recordOverlapsWindow, reportsInRange } from '@/maps/drought/constants'
import {
  CORRECTION_MODEL_OPTIONS,
  calculateCorrectedPm25,
  DEFAULT_CORRECTION_MODEL,
} from '@/maps/airquality/lib/corrections'
import { cadastreZones } from '@/maps/bcassessment/bylaws/cadastre'
import { zoneProvision } from '@/maps/bcassessment/bylaws/sources'
import { normalizePid, type CityFeature } from '@/maps/bcassessment/bylaws/cityLayers'
import { census } from '../src/maps/regions'
import { reader } from '../src/maps/source'

function source<T>(path: string): T {
  const file = path.replace('/data/census/', 'census/output/')
  return JSON.parse(readFileSync(new URL('../../../vendor/bcdatamapper/datascrapers/' + file, import.meta.url), 'utf8'))
}
const catalog = source<CensusCatalog>(CENSUS_CATALOG_URL)
describe('Census variable maps', () => {
  it.each(['cd', 'csd', 'ct', 'da'] as const)(
    'joins the full %s catalogue by ID and retains missing values',
    async (level) => {
      const { places } = await census(
        {
          ...reader(new AbortController().signal),
          geo: async (path) => source<GeoJSON.FeatureCollection>(path).features.reverse(),
          json: async <T>(path: string) => source<T>(path),
        },
        false,
        level,
      )
      let checked = 0
      for (const category of catalog.categories) {
        const data = source<CensusCategoryData>(categoryPath(level, category.id))
        const vectors = new Set(data.vectors)
        const variables = filterVariables(category, 'all', '')
        expect(
          variables.every((v) => vectors.has(v.id)),
          category.id,
        ).toBe(true)
        checked += variables.length
        const vector = variables.at(-1)!
        const values = getVariableValues(data, vector.id)
        const actual = mapColours('census', places, {
          kind: 'variable',
          vector: vector.id,
          label: vector.label,
          category: category.id,
          level,
          values,
        })
        const table = resultTable(places, places, actual)
        const numbers = Array.from(values.values()).filter((v): v is number => v != null)
        const lo = Math.min(...numbers),
          hi = Math.max(...numbers)
        const i = data.vectors.indexOf(vector.id)
        const expected = places.map((p) => data.data[p.facts!.geoUid!]?.[i] ?? null)
        if (expected.every((n) => n === null)) {
          expect(actual.ends).toBeUndefined()
          expect(actual.subtitle).toBe('Suppressed or unavailable')
        }
        expect(table.rows.map((row) => row.cells[1])).toEqual(expected)
        expect(actual.keys.map((k) => k.color)).toEqual(expected.map((v) => getChoroplethColor(v, lo, hi)))
      }
      expect(checked).toBe(catalog.totalVariables)
    },
  )
  it('searches by vector ID and demographic group and preserves suppressed cells', () => {
    const category = catalog.categories.find((c) => c.id === 'age')!
    const v = category.variables.find((v) => v.type === 'Female')!
    expect(filterVariables(category, 'Female', v.id.toLowerCase())).toContain(v)
    expect(filterVariables(category, 'Male', v.id)).not.toContain(v)
    expect(getVariableValues({ vectors: ['x'], data: { a: [null], b: [0] } }, 'x')).toEqual(
      new Map([
        ['a', null],
        ['b', 0],
      ]),
    )
    expect(() => categoryPath('da', '../cd')).toThrow()
  })
})
it('maps the peak overlapping drought report across years, including the last day, and keeps two missing states', () => {
  const places: Place[] = [
    {
      title: 'Upper',
      layer: 'Basins',
      detail: [],
      facts: {
        drought: [
          ['2024-12-27', 4, '2025-01-02'],
          ['2025-01-02', 2, '2025-01-07'],
        ],
      },
    },
    { title: 'Lower', layer: 'Basins', detail: [], facts: { drought: [['2025-01-02', null, '2025-01-07']] } },
    { title: 'Old', layer: 'Basins', detail: [], facts: { drought: [['2024-12-29', 5]] } },
  ]
  const range = { from: '2024-12-31', to: '2025-01-02' }
  const scale = mapColours('drought', places, { kind: 'drought', date: range.from, range })
  expect(places.map((p) => scale.measurement?.(p))).toEqual([4, null, undefined])
  expect(scale.keys[1].label).not.toBe(scale.keys[2].label)
  expect(reportsInRange(places[0].facts!.drought!, { from: range.to, to: range.to })).toHaveLength(2)
  const { startMs, endMs } = reportWindow(range)
  expect(
    recordOverlapsWindow({ startDateMs: Date.parse('2025-01-02T14:00:00Z'), endDateMs: null }, startMs, endMs),
  ).toBe(true)
  expect(validRange({ from: '2025-02-29', to: '' })).toBe(false)
  const params = new URLSearchParams('tab=drought')
  for (const value of [range, { from: '', to: '' }, { from: '', to: '2025-01-03' }, undefined]) {
    writeDroughtRange(params, value)
    expect(droughtRange(params)).toEqual(value)
    expect(params.get('tab')).toBe('drought')
  }
})
it('uses identical recent PM2.5 models for station measurements, retaining real zero and missing humidity', () => {
  const stations: Place[] = [12, 0, null].map((pm25, i) => ({
    title: 'Monitor ' + i,
    detail: [],
    layer: 'PA',
    facts: { station: { network: 'PA', id: String(i), pm25, humidity: i ? null : 75 } },
  }))
  expect(defaultChoice('air', stations)).toEqual({ kind: 'correction', model: DEFAULT_CORRECTION_MODEL })
  for (const { value: model } of CORRECTION_MODEL_OPTIONS) {
    const map = mapColours('air', stations, { kind: 'correction', model })
    const table = resultTable(stations, stations, map)
    expect(table.rows.map((r) => r.cells[1])).toEqual([
      calculateCorrectedPm25({ pm25Recent: 12, metadata: { humidity: 75 } }, model).correctedPm25,
      calculateCorrectedPm25({ pm25Recent: 0 }, model).correctedPm25,
      null,
    ])
  }
  expect(calculateCorrectedPm25({ pm25Recent: null }, 'epaBarkjohn').correctedPm25).toBeNull()
})
it('shares the City multi-record code split and official provisions, without inferring missing codes', () => {
  const records = ['RS2; C2', ' RS2 ', null].map(
    (Zoning) =>
      ({ type: 'Feature', geometry: { type: 'Polygon', coordinates: [] }, properties: { Zoning } }) as CityFeature,
  )
  expect(cadastreZones(records)).toEqual(['C2', 'RS2'])
  expect(cadastreZones([])).toEqual([])
  expect(zoneProvision('RS2')?.url).toContain('#page=')
  expect(zoneProvision('UNKNOWN')).toBeUndefined()
  expect(normalizePid('013-661-442')).toBe('013661442')
  expect(normalizePid('013-661-44x')).toBeNull()
})

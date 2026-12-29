import { readFileSync } from 'node:fs'
import { gunzipSync } from 'node:zlib'
import { describe, expect, it } from 'vitest'
import {
  categoryIndex,
  countByCategory,
  ENMODS_CATEGORIES,
  filterLocations,
  recencyCutoff,
  type EnmodsCategoryId,
  type EnmodsLocation,
} from './data'

const ALL = new Set<EnmodsCategoryId>(ENMODS_CATEGORIES.map((category) => category.id))

const location = (properties: EnmodsLocation['properties']): EnmodsLocation => ({
  type: 'Feature',
  geometry: { type: 'Point', coordinates: [-122.75, 53.9] },
  properties,
})

const LOCATIONS = [
  location({ ID: 'E1', NAME: 'Fraser at Hansard', TYPE: 'River, Stream, or Creek', LATEST_FIELD_VISIT: '2026-06-01' }),
  location({ ID: 'E2', NAME: 'Mill stack', TYPE: 'Stack', GROUP_NAMES: ['1721'], LATEST_FIELD_VISIT: '2015-03-02' }),
  location({ ID: 'E3', NAME: 'Old well', TYPE: 'Well' }),
  location({ ID: 'E4', NAME: 'Mystery' }),
]
const AUTHORIZATIONS = { 1721: { description: 'NORTHERN PULP LTD.', type: 'Authorization' } }

describe('EnMoDS categories', () => {
  it('puts every source type in one category, and an unknown one in Other', () => {
    const types = ENMODS_CATEGORIES.flatMap((category) => category.types as readonly string[])
    expect(new Set(types).size).toBe(types.length)
    expect(ENMODS_CATEGORIES[categoryIndex('Well')].id).toBe('ground')
    expect(ENMODS_CATEGORIES[categoryIndex('River, Stream, or Creek')].id).toBe('surface')
    expect(ENMODS_CATEGORIES[categoryIndex('Something new')].id).toBe('other')
    expect(ENMODS_CATEGORIES[categoryIndex(undefined)].id).toBe('other')
  })

  it('names every type in the bcdatamapper snapshot', () => {
    const manifest = JSON.parse(
      readFileSync('vendor/bcdatamapper/datascrapers/bc/enmods/output/manifest.json', 'utf8'),
    ) as { types: Record<string, number> }
    const unnamed = Object.keys(manifest.types).filter(
      (type) => type !== '(none)' && ENMODS_CATEGORIES[categoryIndex(type)].id === 'other',
    )
    expect(unnamed).toEqual([])
  })

  it('counts by category in the legend order', () => {
    expect(countByCategory(LOCATIONS)).toEqual([1, 1, 1, 0, 0, 1])
  })
})

describe('filterLocations', () => {
  it('searches the permit holder as well as the location', () => {
    const found = filterLocations(LOCATIONS, AUTHORIZATIONS, {
      search: 'northern pulp',
      categories: ALL,
      visitedSince: null,
    })
    expect(found.map((entry) => entry.properties.ID)).toEqual(['E2'])
  })

  it('keeps only the chosen categories', () => {
    const found = filterLocations(LOCATIONS, AUTHORIZATIONS, {
      search: '',
      categories: new Set<EnmodsCategoryId>(['ground', 'other']),
      visitedSince: null,
    })
    expect(found.map((entry) => entry.properties.ID)).toEqual(['E3', 'E4'])
  })

  it('drops locations never visited, or visited before the cutoff, only when a window is chosen', () => {
    const since = recencyCutoff('2y', new Date('2026-12-04T00:00:00Z'))
    expect(since).toBe('2024-12-04')
    const found = filterLocations(LOCATIONS, AUTHORIZATIONS, { search: '', categories: ALL, visitedSince: since })
    expect(found.map((entry) => entry.properties.ID)).toEqual(['E1'])
    expect(recencyCutoff('all', new Date())).toBeNull()
  })
})

describe('the synced snapshot', () => {
  it('reads as the page expects', () => {
    const dir = 'vendor/bcdatamapper/datascrapers/bc/enmods/output/'
    const collection = JSON.parse(gunzipSync(readFileSync(`${dir}enmods_locations.geojson.gz`)).toString()) as {
      features: EnmodsLocation[]
    }
    const authorizations = JSON.parse(gunzipSync(readFileSync(`${dir}enmods_authorizations.json.gz`)).toString())
    const missing = collection.features
      .flatMap((feature) => feature.properties.GROUP_NAMES ?? [])
      .filter((permit) => !authorizations[permit])
    expect(missing).toEqual([])
    expect(
      collection.features.every((feature) =>
        /^\d{4}-\d{2}-\d{2}$/.test(feature.properties.LATEST_FIELD_VISIT ?? '2000-01-01'),
      ),
    ).toBe(true)
  })
})

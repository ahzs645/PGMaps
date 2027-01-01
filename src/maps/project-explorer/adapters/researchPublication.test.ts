import { expect, it } from 'vitest'
import { measures } from '@/features/publication/model'
import { researchPublicationSources } from './researchPublication'
import type { ExplorerLocationFeatureProperties } from './researchRecordsTypes'

function points(counts: number[]): GeoJSON.FeatureCollection<GeoJSON.Point, ExplorerLocationFeatureProperties> {
  return {
    type: 'FeatureCollection',
    features: counts.map((count, i) => ({
      type: 'Feature',
      geometry: { type: 'Point', coordinates: [-123 - i / 10, 54] },
      properties: {
        id: String(i),
        name: `Place ${i}`,
        count,
        dominantType: 'report',
        radius: 12,
        color: '#456789',
        bandCounts: [count],
      },
    })),
  }
}

it('exports only mapped links, preserving provenance by place ID and dropping screen styling', () => {
  const places = [
    { id: '1', coordinateSource: 'nominatim_osm' },
    { id: 'unmapped', coordinateSource: null },
    { id: '0', coordinateSource: 'manual_proxy' },
  ]
  const [source] = researchPublicationSources('River project', points([7, 2]), places, 2010)
  expect(source.name).toContain('2010s')
  expect(source.features).toHaveLength(2)
  expect(source.skipped).toBe(1)
  expect(source.features[0].properties).toEqual({
    id: '0',
    name: 'Place 0',
    count: 7,
    dominantType: 'report',
    coordinateSource: 'manual_proxy',
  })
  expect(source.credit).toContain('River project · © OpenStreetMap contributors · 9 mapped links')
  expect(source.credit).toContain('may be proxies')
  expect(measures(source).map((attribute) => attribute.key)).toEqual(['count'])
  expect(source.style).toMatchObject({ type: 'size', column: 'count' })
  expect(researchPublicationSources('No results', points([]), places, null)).toEqual([])
})

it('keeps rare high counts visible when tied quantiles collapse, and reserves credit space for caveats', () => {
  const collection = points([6, 1, 1, 1, 1, 1, 1])
  const locations = collection.features.map(({ properties }) => ({ id: properties.id, coordinateSource: null }))
  const [source] = researchPublicationSources('Long title '.repeat(25), collection, locations, null)
  expect(source.style).toMatchObject({ type: 'size', classification: 'equal-interval', breaks: [3.5] })
  expect(source.credit.length).toBeLessThanOrEqual(160)
  expect(source.credit).toContain('12 mapped links')
  expect(source.credit).not.toContain('OpenStreetMap')
})

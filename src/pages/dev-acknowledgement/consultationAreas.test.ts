import { describe, expect, it } from 'vitest'
import { consultationMatches, readConsultationAreas } from './consultationAreas'

const cell = (west: number, south: number, properties: Record<string, unknown>) => ({
  type: 'Feature',
  geometry: {
    type: 'Polygon',
    coordinates: [
      [
        [west, south],
        [west + 1, south],
        [west + 1, south + 1],
        [west, south + 1],
        [west, south],
      ],
    ],
  },
  properties,
})
const file = (...features: unknown[]) => JSON.stringify({ type: 'FeatureCollection', features })
const read = (text: string) => readConsultationAreas(text, 'cells.geojson', '2026-12-23')

describe('a consultation file the person adds', () => {
  it('lists the square’s organizations as contacts, once each', () => {
    const areas = read(file(cell(-123, 53, { names: ['Example Nation', 'Example Nation', ' Other '], size_km: 15 })))
    const matches = consultationMatches(areas, 53.5, -122.5)
    expect(matches.map((item) => [item.source, item.name])).toEqual([
      ['cad', 'Example Nation'],
      ['cad', 'Other'],
    ])
    expect(matches[0].detail).toContain('15 km square')
    expect(consultationMatches(areas, 55, -122.5)).toEqual([])
  })

  it('keeps names and shapes only, never contact details', () => {
    const areas = read(
      file(cell(-123, 53, { orgs: ['Example Nation'], email: 'person@example.org', phone: '555-0100' })),
    )
    expect(JSON.stringify(areas)).not.toMatch(/person@example|555-0100/)
    expect(areas.cells[0].names).toEqual(['Example Nation'])
  })

  it('says what is wrong with a file it cannot use', () => {
    expect(() => read('not json')).toThrow('not GeoJSON')
    expect(() => read(file())).toThrow('no consultation areas')
    expect(() => read(file(cell(-123, 53, { title: 'x' })))).toThrow('no consultation areas')
    expect(() => read(file(cell(1200000, 500000, { names: ['Example Nation'] })))).toThrow('longitude and latitude')
  })
})

import { describe, expect, it } from 'vitest'
import { type Shape, toAlbers } from '@/lib/geo/albersOverlay'
import { boundsOf, type CityFeature } from './cityLayers'
import { reviewExhibitFootprints, screenZoningExhibits, ZONING_EXHIBITS } from './zoningExhibits'

function box(west: number, east: number): Shape {
  return {
    type: 'Polygon',
    coordinates: [
      [
        [west, 53.91],
        [east, 53.91],
        [east, 53.911],
        [west, 53.911],
        [west, 53.91],
      ],
    ],
  }
}

function exhibit(id: string, adopted: string, expected: string, geometry: Shape) {
  return {
    id,
    number: id,
    adopted,
    expected,
    geometry,
    extent: boundsOf(geometry),
    subject: 'Test lot',
    method: 'native' as const,
    source: 'https://example.com/map.pdf',
    adoptionSource: null,
    edgeReviewMetres: 2,
  }
}

function zone(code: string, geometry: Shape): CityFeature {
  return { type: 'Feature', geometry, properties: { ZONECODE: code } }
}

describe('published amendment exhibits', () => {
  it('removes only the shared footprint of a later adopted exhibit from the older comparison', () => {
    const newer = box(-122.75, -122.7495)
    const older = box(-122.751, -122.75 + 0.0005)
    const forecast = reviewExhibitFootprints(
      [
        { exhibit: exhibit('newer', '2026-01-01', 'RS3', newer), footprint: toAlbers(newer) },
        { exhibit: exhibit('older', '2015-01-01', 'RS2', older), footprint: toAlbers(older) },
      ],
      [zone('RS2', box(-122.751, -122.75)), zone('RS3', newer)],
    )
    expect(forecast.map(({ status }) => status)).toEqual(['mapped', 'mapped'])
    expect(forecast[1].labels.map(({ name }) => name)).toEqual(['RS2'])
    expect(forecast[1].notes.some((note) => note.includes('excludes the shared footprint'))).toBe(true)
  })

  it('flags a different material zone and retains the original exhibit outline', () => {
    const boundary = box(-122.751, -122.75)
    const [result] = reviewExhibitFootprints(
      [{ exhibit: exhibit('test', '2024-01-01', 'RM5', boundary), footprint: toAlbers(boundary) }],
      [zone('RS2', boundary)],
    )
    expect(result.status).toBe('review')
    expect(result.geometry).toBeTruthy()
    expect(result.notes.join(' ')).toContain('GIS shows RS2 where the amendment specifies RM5')
  })

  it('keeps map-edge slivers in the raw areas without flagging a material zone difference', () => {
    const boundary = box(-122.751, -122.75)
    const [result] = reviewExhibitFootprints(
      [{ exhibit: exhibit('test', '2024-01-01', 'RM5', boundary), footprint: toAlbers(boundary) }],
      [zone('RM5', box(-122.751, -122.75002)), zone('RS2', box(-122.75002, -122.75))],
    )
    expect(result.labels.map(({ name }) => name)).toContain('RS2')
    expect(result.notes.join(' ')).toContain('fall within the 2 m edge review margin')
    expect(result.status).toBe('mapped')
  })

  it('shows the whole-lot Weisbrod exhibit without presenting the current GIS as confirmed', () => {
    const wholeLot = ZONING_EXHIBITS.find(({ number }) => number === '9435')!
    const overlaps = screenZoningExhibits(toAlbers(wholeLot.geometry), wholeLot.geometry, null)
    expect(overlaps.find(({ id }) => id === wholeLot.id)).toMatchObject({ status: 'review', labels: [] })
  })
})

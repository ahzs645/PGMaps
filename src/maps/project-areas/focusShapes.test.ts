import { describe, expect, it } from 'vitest'

import { YEAR_STOPS } from '@/lib/lidar/bcLidarIndex'

import { outlineShape, outsideMask, yearColour } from './focusShapes'

const square = (x: number) => [
  [
    [x, 0],
    [x + 1, 0],
    [x + 1, 1],
    [x, 1],
    [x, 0],
  ],
]

describe('focus shapes', () => {
  it('colours a stop year as the stop and holds past the ends', () => {
    for (const [year, colour] of YEAR_STOPS) expect(yearColour(year)).toBe(colour)
    expect(yearColour(1990)).toBe(YEAR_STOPS[0][1])
    expect(yearColour(2040)).toBe(YEAR_STOPS[YEAR_STOPS.length - 1][1])
    expect(yearColour(2020)).toMatch(/^#[0-9a-f]{6}$/)
  })

  it('joins every polygon of an answer into one shape', () => {
    const one = outlineShape({
      type: 'FeatureCollection',
      features: [{ type: 'Feature', properties: {}, geometry: { type: 'Polygon', coordinates: square(0) } }],
    })
    expect(one).toEqual({ type: 'Polygon', coordinates: square(0) })
    const two = outlineShape({
      type: 'FeatureCollection',
      features: [
        { type: 'Feature', properties: {}, geometry: { type: 'Polygon', coordinates: square(0) } },
        { type: 'Feature', properties: {}, geometry: { type: 'MultiPolygon', coordinates: [square(2)] } },
        { type: 'Feature', properties: {}, geometry: { type: 'Point', coordinates: [5, 5] } },
      ],
    })
    expect(two).toEqual({ type: 'MultiPolygon', coordinates: [square(0), square(2)] })
    expect(outlineShape({ type: 'FeatureCollection', features: [] })).toBeNull()
  })

  it('cuts each part’s outer ring out of the world', () => {
    const mask = outsideMask({ type: 'MultiPolygon', coordinates: [square(0), square(2)] })
    expect(mask.geometry.coordinates).toHaveLength(3)
    expect(mask.geometry.coordinates[1]).toEqual(square(0)[0])
    expect(mask.geometry.coordinates[2]).toEqual(square(2)[0])
  })
})

import booleanPointInPolygon from '@turf/boolean-point-in-polygon'
import { describe, expect, it } from 'vitest'
import { areaLookup } from './areaLookup'

const square = (x: number, y: number, size: number) => [
  [x, y],
  [x + size, y],
  [x + size, y + size],
  [x, y + size],
  [x, y],
]
const area = (geometry: GeoJSON.Polygon | GeoJSON.MultiPolygon) => ({
  type: 'Feature' as const,
  properties: {},
  geometry,
})
const areas = [
  area({ type: 'Polygon', coordinates: [square(0, 0, 4), square(1, 1, 1)] }),
  area({ type: 'Polygon', coordinates: [square(4, 0, 4)] }),
  // Two islands with the first area between them.
  area({ type: 'MultiPolygon', coordinates: [[square(-3, 0, 2)], [square(9, 0, 2)]] }),
  area({ type: 'Polygon', coordinates: [square(2, 2, 4)] }),
]

describe('areaLookup', () => {
  it('answers as a test of every area does, holes, islands, overlaps and edges included', () => {
    const at = areaLookup(areas)
    for (let x = -4; x <= 12; x += 0.5)
      for (let y = -1; y <= 7; y += 0.5) {
        const all = areas.flatMap((feature, i) =>
          booleanPointInPolygon({ type: 'Point', coordinates: [x, y] }, feature) ? [i] : [],
        )
        expect(at(x, y), `${x}, ${y}`).toEqual(all)
      }
  })

  it('keeps an answer', () => {
    const at = areaLookup(areas)
    expect(at(3, 3)).toEqual([0, 3])
    expect(at(3, 3)).toBe(at(3, 3))
  })
})

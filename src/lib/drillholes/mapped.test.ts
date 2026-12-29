import { describe, expect, it } from 'vitest'
import { frameOf } from './geometry'
import { barriersOf, boxFilter, unitAt } from './mapped'
import type { Site } from './sites'

const at = (lon: number, lat: number) => ({ lon, lat, elevation: 0 }) as Site
const square = (from: number, to: number) => [
  [from, from],
  [to, from],
  [to, to],
  [from, to],
  [from, from],
]
const feature = (type: string, coordinates: unknown, properties = {}) => ({
  geometry: { type, coordinates },
  properties,
})

describe('the mapped geology under the holes', () => {
  it('asks for a rounded box, not where the holes are', () => {
    const filter = boxFilter([at(-122.0123, 53.0456), at(-122.0311, 53.0612)])
    expect(filter).toBe("BBOX(GEOMETRY,-122.05,53.00,-122.00,53.10,'EPSG:4326')")
  })
  it('asks for nothing without holes, or with holes from all over', () => {
    expect(boxFilter([])).toBeNull()
    expect(boxFilter([at(-122, 53), at(-120, 55)])).toBeNull()
  })
  it('turns fault lines into metres from the holes', () => {
    const frame = frameOf([at(-122, 53)], null)
    const line = [
      [-122, 53],
      [-122, 53.01],
      [-121.99, 53.01],
    ]
    const [first, second] = barriersOf([feature('MultiLineString', [line]), feature('Point', [0, 0])], frame)
    expect(first[1] - first[3]).toBeCloseTo(1112, -2)
    expect(second[2] - second[0]).toBeCloseTo(670, -2)
    expect(barriersOf([feature('LineString', line)], frame)).toHaveLength(2)
  })
  it('names the unit round a place, but not one with a gap there', () => {
    const units = [
      feature('Polygon', [square(0, 9), square(4, 6)], { STRATIGRAPHIC_NAME: 'Outer Group' }),
      feature('MultiPolygon', [[square(4, 6)]], { STRATIGRAPHIC_NAME: 'Inner Group', ROCK_TYPE_DESCRIPTION: 'basalt' }),
    ]
    expect(unitAt(units, at(1, 1))?.name).toBe('Outer Group')
    expect(unitAt(units, at(5, 5))).toEqual({ name: 'Inner Group', rock: 'basalt', age: '' })
    expect(unitAt(units, at(20, 20))).toBeNull()
  })
})

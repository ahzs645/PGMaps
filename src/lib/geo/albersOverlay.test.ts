import { expect, it } from 'vitest'
import { overlapsWith, toAlbers, type Shape } from './albersOverlay'

const box = (west: number, south: number, size: number) => [
  [west, south],
  [west + size, south],
  [west + size, south + size],
  [west, south + size],
  [west, south],
]

it('measures the parts of a many-part record that reach the footprint, holes and all', () => {
  const footprint: Shape = { type: 'Polygon', coordinates: [box(-122, 54, 0.01)] }
  const near = [box(-122.02, 53.98, 0.05), box(-122, 54, 0.005)]
  const elsewhere = Array.from({ length: 4000 }, (_, i) => [
    box(-130 + (i % 80) * 0.05, 56 + Math.floor(i / 80) * 0.05, 0.04),
  ])
  const alone = overlapsWith(footprint, [{ type: 'MultiPolygon', coordinates: [near] }])
  const all = overlapsWith(footprint, [{ type: 'MultiPolygon', coordinates: [...elsewhere, near] }])
  expect(alone.coveredHa).toBeCloseTo(alone.footprintHa * 0.75, 1)
  expect(all).toEqual(alone)
})

it('covers nothing when no part comes near', () => {
  const footprint: Shape = { type: 'Polygon', coordinates: [box(-122, 54, 0.01)] }
  expect(overlapsWith(footprint, [{ type: 'Polygon', coordinates: [box(-120, 54, 0.01)] }])).toMatchObject({
    eachHa: [0],
    coveredHa: 0,
  })
})

it('projects a line of many parts', () => {
  const part = [
    [-122, 54],
    [-121.99, 54],
  ]
  const lines = toAlbers({ type: 'MultiLineString', coordinates: [part, part] })
  expect(lines.getNumGeometries()).toBe(2)
  expect(lines.getLength()).toBeCloseTo(2 * toAlbers({ type: 'LineString', coordinates: part }).getLength(), 0)
})

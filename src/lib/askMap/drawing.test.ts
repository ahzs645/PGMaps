import { describe, expect, it } from 'vitest'
import { placeLabels } from './labels'
import { insidePoint, mergeAreas } from './shapes'
import { easeInOut, pathBetween, tracePaths } from './trace'
import type { Annotation, Position } from './types'

const square = (x: number, y: number, size: number): Position[] => [
  [x, y],
  [x + size, y],
  [x + size, y + size],
  [x, y + size],
  [x, y],
]
const annotation = (geometry: GeoJSON.Geometry): Annotation => ({
  id: 'a',
  letter: 'A',
  colour: '#f5a524',
  kind: 'area',
  name: 'A',
  label: 'A',
  geometry,
  anchor: [0, 0],
})

describe('tracePaths', () => {
  it('gives the main outlines a head and lets islets appear whole', () => {
    const rings = [square(0, 0, 1), square(3, 0, 0.9), square(6, 0, 0.8), square(9, 0, 0.7), square(12, 0, 0.05)]
    const paths = tracePaths(annotation({ type: 'MultiPolygon', coordinates: rings.map((ring) => [ring]) }))
    expect(paths.map(({ main }) => main)).toEqual([true, true, true, false, false])
  })

  it('thins a long line and keeps its end', () => {
    const line = Array.from({ length: 5000 }, (_, i): Position => [i / 1000, 0])
    const [path] = tracePaths(annotation({ type: 'LineString', coordinates: line }))
    expect(path.points.length).toBeLessThanOrEqual(502)
    expect(path.points[path.points.length - 1]).toEqual(line[4999])
  })

  it('has nothing to trace for a point', () => {
    expect(tracePaths(annotation({ type: 'Point', coordinates: [0, 0] }))).toEqual([])
  })
})

describe('pathBetween', () => {
  const [path] = tracePaths(
    annotation({
      type: 'LineString',
      coordinates: [
        [0, 0],
        [1, 0],
        [2, 0],
      ],
    }),
  )
  it('cuts the path at both shares', () => {
    const half = pathBetween(path, 0.25, 0.75)
    expect(half.map(([x]) => +x.toFixed(3))).toEqual([0.5, 1, 1.5])
  })
  it('is empty where there is no length, and whole from end to end', () => {
    expect(pathBetween(path, 0.4, 0.4)).toEqual([])
    expect(pathBetween(path, -1, 2)).toHaveLength(3)
  })
  it('eases from 0 to 1', () => {
    expect([easeInOut(0), easeInOut(0.5), easeInOut(1)]).toEqual([0, 0.5, 1])
  })
})

describe('insidePoint', () => {
  it('lands inside a horseshoe, whose centre is outside', () => {
    const horseshoe: Position[] = [
      [0, 0],
      [10, 0],
      [10, 10],
      [8, 10],
      [8, 2],
      [2, 2],
      [2, 10],
      [0, 10],
      [0, 0],
    ]
    const [x, y] = insidePoint({ type: 'Polygon', coordinates: [horseshoe] })!
    expect(y < 2 || x < 2 || x > 8).toBe(true)
  })
  it('takes the largest of merged parts', () => {
    const [x] = insidePoint(
      mergeAreas([
        { type: 'Polygon', coordinates: [square(0, 0, 1)] },
        { type: 'Polygon', coordinates: [square(20, 0, 5)] },
      ]),
    )!
    expect(x).toBeCloseTo(22.5)
  })
})

describe('placeLabels', () => {
  const area = { left: 0, top: 0, right: 500, bottom: 400 }
  it('goes right, turns left at the edge and hides where neither fits', () => {
    expect(placeLabels([{ id: 'a', x: 100, y: 100, width: 120 }], area)).toEqual({ a: 'right' })
    expect(placeLabels([{ id: 'a', x: 450, y: 100, width: 120 }], area)).toEqual({ a: 'left' })
    expect(placeLabels([{ id: 'a', x: 250, y: 100, width: 400 }], area)).toEqual({ a: 'hidden' })
  })
  it('covers no other badge or pill', () => {
    const items = [
      { id: 'a', x: 200, y: 100, width: 100 },
      { id: 'b', x: 260, y: 100, width: 100 },
    ]
    expect(placeLabels(items, area)).toEqual({ a: 'left', b: 'right' })
  })
  it('keeps its side while it still fits', () => {
    const items = [{ id: 'a', x: 250, y: 100, width: 100 }]
    expect(placeLabels(items, area, { a: 'left' })).toEqual({ a: 'left' })
  })
})

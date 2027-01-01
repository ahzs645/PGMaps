import { describe, expect, it } from 'vitest'
import { boundaryGeoJSON, readBoundaryGeoJSON } from './geojson'
import { evaluateBoundaries, inset, outline, plotSquare, type XY } from './geometry'

const plot = {
  id: 'demo',
  source: 'local',
  size: 10,
  crs: 3157 as const,
  origin: [511000, 5971000] as XY,
  ids: new Uint32Array([90, 7, 1, 18, 0, 33, 77, 48]),
  positions: new Float32Array([0, 0, 8, 2, 2, -0.1, 4, 4, 2, 5, 5, 0, 5, 5, 11, 7, 7, 4, 9, 9, 6, 10, 10, 1]),
}
const box = (a: number, b: number): XY[] => [
  [a, a],
  [a, b],
  [b, b],
  [b, a],
]
const outer = outline('include', box(2, 9), plot.size)
const hole = outline('exclude', box(4, 5), plot.size)

describe('local boundary audits', () => {
  it('joins overlapping inclusions and removes exclusion edges, regardless of height, source ID or draw order', () => {
    const before = plot.positions.slice()
    const second = outline('include', box(0, 3), plot.size)
    const { mask, area, count } = evaluateBoundaries(plot, [hole, outer, second])
    expect(Array.from(mask)).toEqual([1, 1, 0, 0, 0, 1, 1, 0])
    expect(count).toBe(4)
    expect(area).toBe(49 + 9 - 1 - 1)
    expect(plot.positions).toEqual(before)
    expect(evaluateBoundaries(plot, [outer, second, hole]).mask).toEqual(mask)
    expect(evaluateBoundaries(plot, [hole])).toMatchObject({ count: 5, area: 99 })
    expect(evaluateBoundaries(plot, [outline('exclude', plotSquare(10), 10)])).toMatchObject({ count: 0, area: 0 })
  })
  it('supports concave outlines, sloped edges and local decimal coordinates', () => {
    const concave = outline(
      'include',
      [
        [0, 0],
        [10, 0],
        [10, 10],
        [6, 10],
        [6, 3],
        [0, 3],
      ],
      10,
    )
    expect(Array.from(evaluateBoundaries(plot, [concave]).mask)).toEqual([1, 1, 0, 0, 0, 1, 1, 1])
    const triangle = outline(
      'include',
      [
        [0, 0],
        [0, 10],
        [10, 0],
      ],
      10,
    )
    expect(evaluateBoundaries(plot, [triangle])).toMatchObject({ count: 5, area: 50 })
    const shifted = outline('include', box(1.23, 5.23), 10)
    const samples = { ...plot, ids: new Uint32Array([7, 0]), positions: new Float32Array([1.23, 2, 30, 1.229, 2, 60]) }
    expect(Array.from(evaluateBoundaries(samples, [shifted]).mask)).toEqual([1, 0])
    expect(() => inset(concave.vertices, 1, 10)).toThrow(/convex/)
  })
  it('moves every convex edge the requested distance and rejects invalid drawings or collapsed insets', () => {
    const shape = inset(plotSquare(10), 1, 10)
    expect(evaluateBoundaries(plot, [shape])).toMatchObject({ count: 6, area: 64 })
    const diamond = inset(
      [
        [5, 0],
        [10, 5],
        [5, 10],
        [0, 5],
      ],
      Math.SQRT2,
      10,
    )
    expect(evaluateBoundaries(plot, [diamond]).area).toBeCloseTo(18)
    expect(() => inset(plotSquare(10), 5, 10)).toThrow(/too large/)
    expect(() =>
      outline(
        'include',
        [
          [0, 0],
          [9, 9],
          [9, 0],
          [0, 9],
        ],
        10,
      ),
    ).toThrow(/crosses/)
    expect(() =>
      outline(
        'include',
        [
          [0, 0],
          [1, 1],
          [2, 2],
        ],
        10,
      ),
    ).toThrow()
    expect(() =>
      outline(
        'include',
        [
          [0, 0],
          [0, 0],
          [1, 1],
        ],
        10,
      ),
    ).toThrow(/repeated/)
    expect(() => outline('include', box(0, 11), 10)).toThrow(/beyond/)
  })
  it.each([3157, 3005] as const)('reopens editable WGS84 rings without moving points in EPSG:%i', (crs) => {
    const site = { ...plot, crs, origin: crs === 3005 ? ([1000000, 900000] as XY) : plot.origin }
    const shapes = [outer, hole, outline('include', box(1.234, 6.123), 10)]
    const text = boundaryGeoJSON(site, shapes)
    const file = JSON.parse(text)
    expect(file.features[1].properties.operation).toBe('exclude')
    const ring = file.features[0].geometry.coordinates[0]
    expect(ring.at(-1)).toEqual(ring[0])
    expect(ring[0][0]).toBeLessThan(-120)
    expect(ring[0][1]).toBeGreaterThan(50)
    expect(readBoundaryGeoJSON(site, text)).toEqual(shapes)
    const polygon = { type: 'Polygon', coordinates: [ring, file.features[1].geometry.coordinates[0]] }
    expect(readBoundaryGeoJSON(site, JSON.stringify(polygon))).toEqual([outer, hole])
    expect(() => readBoundaryGeoJSON({ ...site, id: 'other' }, text)).toThrow(/different plot/)
    expect(() => readBoundaryGeoJSON({ ...site, source: 'other' }, text)).toThrow(/different plot/)
    ring.pop()
    expect(() => readBoundaryGeoJSON(site, JSON.stringify(file))).toThrow()
  })
  it('rejects malformed files, non-polygon geometry and off-plot locations', () => {
    for (const text of [
      '{',
      'null',
      '{"type":"FeatureCollection","features":[]}',
      '{"type":"Point","coordinates":[1,2]}',
      JSON.stringify({
        type: 'Polygon',
        coordinates: [
          [
            [-124, 55],
            [-124, 56],
            [-125, 55],
            [-124, 55],
          ],
        ],
      }),
    ])
      expect(() => readBoundaryGeoJSON(plot, text)).toThrow()
  })
})

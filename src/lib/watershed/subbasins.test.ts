import area from '@turf/area'
import { describe, expect, it } from 'vitest'
import { splitWatersheds, subbasinCollection, type Outline } from './subbasins'

/** A square of `d` degrees with its south-west corner at (x, y), near Prince George. */
const square = (x: number, y: number, d: number): Outline => ({
  type: 'Polygon',
  coordinates: [
    [
      [-122.8 + x, 53.9 + y],
      [-122.8 + x + d, 53.9 + y],
      [-122.8 + x + d, 53.9 + y + d],
      [-122.8 + x, 53.9 + y + d],
      [-122.8 + x, 53.9 + y],
    ],
  ],
})

describe('sub-basins between break points (fresh frs_watershed_split)', () => {
  // Three nested watersheds down one stream and one on a side branch, given out of order.
  const mouth = { point: { name: 'mouth' }, outline: square(0, 0, 0.1) }
  const middle = { point: { name: 'middle' }, outline: square(0.02, 0.02, 0.06) }
  const head = { point: { name: 'head' }, outline: square(0.04, 0.04, 0.02) }
  const branch = { point: { name: 'branch' }, outline: square(0.0, 0.08, 0.015) }
  const result = splitWatersheds([head, branch, mouth, middle])

  it('orders them largest first and takes each smaller watershed out of the ones below it', () => {
    expect(result.map((s) => s.point.name)).toEqual(['mouth', 'middle', 'head', 'branch'])
    // The head lies inside the middle one, already taken out of the mouth's: it takes nothing more.
    expect(result.map((s) => s.upstream)).toEqual([2, 1, 0, 0])
    // Nested squares: mouth − middle − branch; middle − head; head and branch whole.
    const whole = (o: Outline) => area(o)
    expect(result[0].areaM2).toBeCloseTo(whole(mouth.outline) - whole(middle.outline) - whole(branch.outline), -2)
    expect(result[1].areaM2).toBeCloseTo(whole(middle.outline) - whole(head.outline), -2)
    expect(result[2].areaM2).toBeCloseTo(whole(head.outline), -2)
  })

  it('tiles the largest watershed without overlap', () => {
    const sum = result.reduce((m, s) => m + s.areaM2, 0)
    expect(sum / result[0].watershedM2).toBeCloseTo(1, 6)
  })

  it('carries each point through to GeoJSON with its areas in km²', () => {
    const fc = subbasinCollection(result)
    expect(fc.features).toHaveLength(4)
    expect(fc.features[2].properties).toMatchObject({ name: 'head', area_km2: expect.any(Number) })
    expect(fc.features[0].geometry.type).toBe('MultiPolygon')
  })

  it('leaves a watershed with nothing left empty, not whole', () => {
    const [first, second] = splitWatersheds([mouth, { point: { name: 'same' }, outline: square(0, 0, 0.1) }])
    expect(first.areaM2 + second.areaM2).toBeCloseTo(area(mouth.outline), -2)
    expect([first.outline, second.outline].filter((o) => o === null)).toHaveLength(1)
  })
  it('does not count a neighbour that only shares a border as upstream', () => {
    // Touching squares whose shared edge is digitized a hair apart, as neighbouring FWA watersheds are.
    const left = { point: { name: 'left' }, outline: square(0, 0, 0.05) }
    const right = { point: { name: 'right' }, outline: square(0.05 - 1e-7, 0, 0.04) }
    const nested = { point: { name: 'nested' }, outline: square(0.01, 0.01, 0.02) }
    const split = splitWatersheds([left, right, nested])
    expect(split.map((s) => [s.point.name, s.upstream])).toEqual([
      ['left', 1],
      ['right', 0],
      ['nested', 0],
    ])
    // The sliver is still taken out, so the pieces never overlap.
    expect(split[0].areaM2).toBeLessThan(area(left.outline) - area(nested.outline))
  })
})

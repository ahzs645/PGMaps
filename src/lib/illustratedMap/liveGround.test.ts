import { describe, expect, it } from 'vitest'
import { outsideOf } from './liveGround'

const square = (x0: number, y0: number, x1: number, y1: number): GeoJSON.Position[] => [
  [x0, y0],
  [x1, y0],
  [x1, y1],
  [x0, y1],
  [x0, y0],
]
const feature = (...rings: GeoJSON.Position[][]): GeoJSON.Feature => ({
  type: 'Feature',
  properties: {},
  geometry: { type: 'Polygon', coordinates: rings },
})
function area(ring: GeoJSON.Position[]) {
  let sum = 0
  for (let i = 0, j = ring.length - 1; i < ring.length; j = i++)
    sum += (ring[j][0] - ring[i][0]) * (ring[j][1] + ring[i][1])
  return sum / 2
}

describe('outsideOf', () => {
  it('cuts each piece of land out of the world, holes wound against the outer ring', () => {
    const out = outsideOf({
      type: 'FeatureCollection',
      features: [feature(square(0, 0, 1, 1)), feature(square(2, 0, 3, 1))],
    })
    expect(out.features).toHaveLength(1)
    const [world, ...holes] = (out.features[0].geometry as GeoJSON.Polygon).coordinates
    expect(area(world)).toBeGreaterThan(0)
    expect(holes).toHaveLength(2)
    for (const hole of holes) expect(area(hole)).toBeLessThan(0)
  })

  it('fills a lake and leaves its island out', () => {
    const out = outsideOf({
      type: 'FeatureCollection',
      features: [feature(square(0, 0, 10, 10), square(2, 2, 8, 8)), feature(square(4, 4, 6, 6))],
    })
    expect(out.features).toHaveLength(2)
    const world = (out.features[0].geometry as GeoJSON.Polygon).coordinates
    expect(world).toHaveLength(2) // only the mainland is cut from the world
    const lake = (out.features[1].geometry as GeoJSON.Polygon).coordinates
    expect(lake).toHaveLength(2)
    expect(area(lake[0])).toBe(36)
    expect(area(lake[1])).toBe(-4)
  })

  it('puts an island in the smallest lake holding it', () => {
    const out = outsideOf({
      type: 'FeatureCollection',
      features: [
        feature(square(0, 0, 20, 20), square(1, 1, 19, 19)),
        feature(square(2, 2, 18, 18), square(5, 5, 15, 15)),
        feature(square(9, 9, 11, 11)),
      ],
    })
    const islandsOf = (index: number) => (out.features[index].geometry as GeoJSON.Polygon).coordinates.length - 1
    expect(islandsOf(0)).toBe(1)
    expect(islandsOf(1)).toBe(1) // the big lake holds the ring of land
    expect(islandsOf(2)).toBe(1) // the inner lake holds the small island
  })

  it('never takes a coast for an island in a lake whose edge its first vertex lies on', () => {
    // The mainland starts at (2, 2), a corner of the lake of another piece of land.
    const mainland: GeoJSON.Position[] = [
      [2, 2],
      [2, -10],
      [20, -10],
      [20, 20],
      [2, 20],
      [2, 2],
    ]
    const out = outsideOf({
      type: 'FeatureCollection',
      features: [feature(square(-5, -5, 2, 5), square(0, 0, 2, 2)), feature(mainland)],
    })
    expect((out.features[0].geometry as GeoJSON.Polygon).coordinates).toHaveLength(3)
    expect((out.features[1].geometry as GeoJSON.Polygon).coordinates).toHaveLength(1)
  })
})

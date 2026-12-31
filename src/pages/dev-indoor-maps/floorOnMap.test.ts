import { describe, expect, it } from 'vitest'
import type { PlanFloor } from './floorPlan'
import { floorOnMap } from './floorOnMap'

const box = (x: number, y: number, size: number) =>
  [
    [x, y],
    [x + size, y],
    [x + size, y + size],
    [x, y + size],
  ] as [number, number][]

describe('a floor on the map', () => {
  it('leaves a courtyard open in the hall round it', () => {
    const plan = {
      rooms: [],
      walkways: [[box(0, 0, 10), box(2, 2, 6).reverse()]],
      stairs: [],
      walls: [],
      doors: [],
      labels: [],
    } as unknown as PlanFloor
    const [hall] = floorOnMap(plan, (x, z) => [x, z]).areas.features
    expect(hall.geometry.coordinates.map((polygon) => polygon.length)).toEqual([2])
  })
  it('draws the walls over the rooms, closed and by longitude and latitude, and leaves out what has no name', () => {
    const plan = {
      rooms: [{ id: '05-100', rings: [box(0, 0, 4)] }],
      walkways: [],
      stairs: [],
      walls: [[box(0, 0, 1)]],
      doors: [],
      labels: [
        { id: '05-100', lines: ['Library', '05-100'], at: [2, 2] },
        { id: '05-101', lines: [], at: [3, 3] },
      ],
    } as unknown as PlanFloor
    const { areas, names } = floorOnMap(plan, (x, z) => [x + 100, z + 50])
    expect(areas.features.map(({ properties }) => properties.part)).toEqual(['room', 'wall'])
    expect(areas.features[1].geometry.coordinates).toEqual([
      [
        [
          [100, 50],
          [101, 50],
          [101, 51],
          [100, 51],
          [100, 50],
        ],
      ],
    ])
    expect(names.features).toHaveLength(1)
    expect(names.features[0].properties.name).toBe('Library\n05-100')
  })
})

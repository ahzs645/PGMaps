import { describe, expect, it } from 'vitest'
import type { FloorPart } from '../floorOnMap'
import { seededRandom } from '@/lib/seededRandom'
import { buildingNames } from '../campusLabels'
import { venueOf } from '../mapFloors'
import { buildingAt, chanceFloor, chanceOn, chanceOutdoors, firstFloor, lookFrom, standsOn } from './teleport'

const square = (west: number, south: number, size: number) => [
  [west, south],
  [west + size, south],
  [west + size, south + size],
  [west, south + size],
  [west, south],
]
const area = <P extends object>(properties: P, coordinates: number[][][][]) => ({
  type: 'Feature' as const,
  properties,
  geometry: { type: 'MultiPolygon' as const, coordinates },
})

describe('the walk’s map', () => {
  it('knows the building that was clicked, but not its courtyard', () => {
    const outlines = {
      type: 'FeatureCollection' as const,
      features: [area({ id: '05' }, [[square(0, 0, 10), square(4, 4, 2)]]), area({ id: '17' }, [[square(20, 0, 5)]])],
    }
    expect(buildingAt(outlines, 1, 1)).toBe('05')
    expect(buildingAt(outlines, 5, 5)).toBeUndefined()
    expect(buildingAt(outlines, 22, 2)).toBe('17')
  })

  it('sets no one down in a wall or beside the floor', () => {
    const part = (name: FloorPart, west: number) => area({ part: name }, [[square(west, 0, 1)]])
    const areas = {
      type: 'FeatureCollection' as const,
      features: [part('room', 0), part('hall', 1), part('stairs', 2), part('wall', 3)],
    }
    expect([0.5, 1.5, 2.5, 3.5, 4.5].map((lng) => standsOn({ areas }, lng, 0.5))).toEqual([
      true,
      true,
      true,
      false,
      false,
    ])
  })

  it('opens a building at a floor of its own', () => {
    const open = Object.keys(buildingNames).filter(firstFloor)
    expect(open).toEqual(expect.arrayContaining(['03', '05', '06', '07', '09', '10', '11', '14']))
    for (const id of open) expect(venueOf(firstFloor(id)!)).toBe(id === '11' || id === '14' ? id : 'main')
  })

  /** A room of 8 by 20 metres, its walls 0.2 m thick. */
  const [east, north] = [1 / 65600, 1 / 111250]
  const box = (west: number, south: number, wide: number, long: number) => {
    const at = (x: number, y: number) => [-122.814 + x * east, 53.893 + y * north]
    return [
      at(west, south),
      at(west + wide, south),
      at(west + wide, south + long),
      at(west, south + long),
      at(west, south),
    ]
  }
  const room = {
    areas: {
      type: 'FeatureCollection' as const,
      features: [
        area({ part: 'room' as const }, [[box(0, 0, 8, 20)]]),
        area({ part: 'wall' as const }, [[box(-0.2, -0.2, 8.4, 20.4), box(0, 0, 8, 20)]]),
      ],
    },
  }

  it('turns someone who would face a wall to where the room is long, and leaves the others', () => {
    const near = [-122.814 + 4 * east, 53.893 + 19 * north] as const
    expect(lookFrom(room, ...near, 0)).toBe(180)
    expect(lookFrom(room, ...near, 183)).toBe(183)
  })

  it('finds a place by chance that is clear of the walls', () => {
    const random = seededRandom(7)
    for (let i = 0; i < 50; i++) {
      const at = chanceOn(room, random)!
      const [x, y] = [(at.lng + 122.814) / east, (at.lat - 53.893) / north]
      expect(Math.min(x, 8 - x, y, 20 - y)).toBeGreaterThan(0.6)
    }
    expect(chanceOn({ areas: { type: 'FeatureCollection', features: [] } }, random)).toBeUndefined()
  })

  it('finds one outdoors that looks at a building and is in none', () => {
    const outlines = { type: 'FeatureCollection' as const, features: [area({ id: '05' }, [[box(0, 0, 60, 60)]])] }
    const random = seededRandom(3)
    for (let i = 0; i < 50; i++) {
      const { lng, lat, bearing } = chanceOutdoors(outlines, random)!
      expect(buildingAt(outlines, lng, lat)).toBeUndefined()
      // One of its corners is straight ahead.
      const ways = box(0, 0, 60, 60).map(
        ([x, y]) => (Math.atan2((x - lng) / east, (y - lat) / north) * 180) / Math.PI - bearing,
      )
      expect(Math.min(...ways.map((way) => Math.abs(((way + 540) % 360) - 180)))).toBeLessThan(0.5)
    }
    const picks = Array.from({ length: 300 }, () => chanceFloor(['1', '14-1'], random))
    expect(new Set(picks)).toEqual(new Set(['1', '14-1', undefined]))
  })
})

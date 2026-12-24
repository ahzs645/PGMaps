import { describe, expect, it } from 'vitest'
import { noAccess, accessProblems } from './accessFiles'
import { addArea, doorOfRoom, drawHint, nearest, onMain, roomOrHallway, withoutLast } from './accessMap'
import type { XZ } from './areaShape'
import { fitCampus, original } from './alignment'
import { entranceSpots, type DoorSpot } from './doorPlaces'
import { entranceCandidates } from './entrances'
import type { FloorShapes } from './floorShapes'
import { venueFrame } from './mapFloors'
import { inBuilding } from './outdoorWalls'
import { campus } from './visitorNetwork.testing'

const square: XZ[] = [
  [0, 0],
  [2, 0],
  [2, 2],
  [0, 2],
]
/** A hallway two metres wide between two walls, each 0.3 m thick, with a room beyond. */
const shapes: FloorShapes = {
  walls: [0, 2, 2.3].map((z) => [
    [-20, z],
    [20, z],
  ]),
  openings: [],
  rooms: [
    {
      id: '1-100',
      ring: [
        [0, 3],
        [4, 3],
        [4, 6],
        [0, 6],
      ],
    },
  ],
}

describe('a drawing on the map', () => {
  it('becomes an area of its own, rounded, or says why it cannot', () => {
    const first = addArea(
      noAccess,
      '2',
      square.map(([x, z]) => [x + 0.00012, z]),
    )
    const second = addArea(first.rules, '2', square)
    expect(first.rules.areas).toEqual([{ id: 'new-area', name: 'New area', floor: '2', ring: square, mode: 'closed' }])
    expect(second.id).not.toBe(first.id)
    expect(accessProblems(second.rules)).toEqual([])
    const crossed = [square[0], square[2], square[1], square[3]]
    expect(() => addArea(noAccess, '2', crossed)).toThrow(/cross/i)
    expect(() => addArea(noAccess, '2', square.slice(0, 2))).toThrow()
  })
  it('takes a room, or a piece of the hallway, but not the inside of a wall', () => {
    expect(roomOrHallway(shapes, [1, 4], 6)?.name).toBe('Room 1-100')
    const ring = roomOrHallway(shapes, [1, 1], 6)!.ring
    const [xs, zs] = [0, 1].map((k) => ring.map((p) => p[k]))
    expect(Math.max(...xs) - Math.min(...xs)).toBeCloseTo(6, 1)
    expect(Math.max(...zs) - Math.min(...zs)).toBeCloseTo(2, 1)
    expect(roomOrHallway(shapes, [1, 2.15], 6)).toBeUndefined()
  })
  it('says what comes next, and can start elsewhere once its last corner is taken back', () => {
    const draw = { how: 'corners' as const, surface: '2' as const, corners: square.slice(0, 3) }
    expect(drawHint(draw)).toBe('3 corners · Tap the first one again to finish.')
    const one = withoutLast(withoutLast(draw))
    expect(one).toMatchObject({ surface: '2', corners: [[0, 0]] })
    expect(withoutLast(one)).toEqual({ how: 'corners', corners: [], surface: undefined })
  })
})

describe('a tap', () => {
  it('goes to the nearest thing in reach, and to nothing further off', () => {
    const at = (x: number) => [x, 0] as const
    expect(nearest([10, 14, 30], at, { x: 13, y: 0 }, 20)).toBe(14)
    expect(nearest([10, 14, 30], at, { x: 60, y: 0 }, 20)).toBeUndefined()
    expect(nearest([10, 14], (x) => (x === 14 ? undefined : at(x)), { x: 13, y: 0 }, 20)).toBe(10)
  })
  it('in a room is its own door, on its own floor', () => {
    const spot = { key: 'room:1-100', floor: '1' } as DoorSpot
    const spots = new Map([[spot.key, spot]])
    expect(doorOfRoom(spots, shapes, '1', [1, 4])).toBe(spot)
    expect(doorOfRoom(spots, shapes, '2', [1, 4])).toBeUndefined()
    expect(doorOfRoom(spots, shapes, '1', [1, 1])).toBeUndefined()
  })
  it('is outdoors where no building stands', () => {
    const { at } = venueFrame('main', fitCampus(original))
    const doors = entranceSpots(entranceCandidates(campus.network))
    expect(doors.filter((door) => !inBuilding(at(...door.at))).map((door) => door.name)).toEqual([])
    expect(inBuilding([-122.8165, 53.8905])).toBe(false)
    expect(onMain('outdoors')).toBe(false)
    expect(onMain('14-2')).toBe(false)
    expect(onMain('B')).toBe(true)
  })
})

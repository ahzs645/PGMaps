import { describe, expect, it } from 'vitest'
import type { CampusMark } from './campusMarks'
import { buildingOf } from './campusMarks'
import { levels } from './facilityRoutes'
import { storeyElevation, venueOf, type Storey } from './mapFloors'
import { nudged, onDrawing, onMap, roomNear, roomsOn, spotAcross, spotOn } from './markPlace'
import type { ModelRoom } from './modelNumbers'

// Made up. None of these are on campus.
const mark: CampusMark = { id: 'water-07', kind: 'water', name: 'Water', floor: '1', building: '07', at: [12, 30] }
const room = (floor: '1' | '2', number: string, at: [number, number]): ModelRoom => ({
  floor,
  number,
  at,
  height: 0,
  listed: true,
})
const rooms = [
  room('1', '07-101', [10, 30]),
  room('1', '05-101', [-90, 0]),
  room('2', '06-201', [13, 31]),
  room('1', 'Lockers 1–20', [12, 30]),
]
const metres = (a: readonly number[], b: readonly number[]) => Math.hypot(a[0] - b[0], a[1] - b[1])

describe('where a mark is', () => {
  it('knows the floors as the drawings do', () => {
    for (const storey of ['B', '1', '2', '3', '4', ...Object.keys(levels)] as Storey[]) {
      expect(buildingOf(storey) ?? 'main', storey).toBe(venueOf(storey))
      expect(storeyElevation(storey)).toBeGreaterThan(0)
      const at: [number, number] = [21.5, 33.25]
      expect(metres(onDrawing(storey, onMap({ floor: storey, at })), at), storey).toBeLessThan(0.001)
    }
  })

  it('has the building and the room of the closest number', () => {
    expect(roomsOn('1', rooms).map((r) => r.number)).toEqual(['07-101', '05-101'])
    expect(roomNear(roomsOn('1', rooms), [12, 30])).toMatchObject({ number: '07-101', metres: 2 })
    expect(spotOn('1', [-80, 0], rooms).building).toBe('05')
    expect(spotOn('14-2', [0, 0], rooms).building).toBe('14')
    expect(roomsOn('14-2', rooms).length).toBeGreaterThan(3)
  })

  it('stays straight above or below, indoors and out', () => {
    expect(spotAcross(mark, '2', rooms)).toEqual({ floor: '2', building: '06', at: [12, 30] })
    const outside = spotAcross(mark, 'outdoors', rooms)
    expect(outside).toEqual({ floor: 'outdoors', at: onMap(mark) })
    const back = spotAcross({ ...mark, building: undefined, floor: 'outdoors', at: outside.at }, '1', rooms)
    expect(metres(back.at, mark.at)).toBeLessThan(0.001)
    // The Sport Centre is somewhere else, so it goes to a room there.
    const sport = spotAcross(mark, '14-2', rooms)
    expect(roomNear(roomsOn('14-2', rooms), sport.at)!.metres).toBe(0)
  })

  it('is nudged the way the screen shows, by the metres asked for', () => {
    for (const from of [mark, { ...mark, floor: 'outdoors' as const, building: undefined, at: onMap(mark) }]) {
      const [lng, lat] = onMap(from)
      const go = (right: number, up: number, bearing: number) =>
        onMap({ floor: from.floor, at: nudged(from, right, up, bearing) })
      expect(go(0, 1, 0)[1]).toBeGreaterThan(lat)
      expect(go(1, 0, 0)[0]).toBeGreaterThan(lng)
      // East is up when the map is turned to the east.
      expect(go(0, 1, 90)[0]).toBeGreaterThan(lng)
      expect(go(1, 0, 90)[1]).toBeLessThan(lat)
    }
    expect(metres(nudged(mark, 0.1, 0, 33), mark.at)).toBeCloseTo(0.1)
    expect(metres(nudged(mark, 0, -1, 200), mark.at)).toBeCloseTo(1)
  })
})

import { describe, expect, it } from 'vitest'
import type { Campus, Place } from './campus'
import { roomLabel } from './roomLabels'
import { withRoomNames } from './roomNames'
import { roomSigns } from './roomSigns'

const place = (name: string, floor: Place['floor'], description: string): Place => ({
  key: 'rm-' + name,
  name,
  description,
  floor,
  local: [0, 0],
})
const rooms = [
  place('07-216', '1', 'Multi Purpose Hall'),
  place('07-217', '1', 'Multi Purpose Lounge'),
  place('06-348', '3', 'Meeting Room'),
]
const { directory } = withRoomNames({
  floors: ['B', '1', '2', '3', '4'],
  directory: {
    count: rooms.length,
    get: (key: string) => rooms.find((room) => room.key === key),
    pick: (number: string, floor: string) => rooms.find((room) => room.name === number && room.floor === floor),
    search: (query: string) =>
      rooms.filter((room) => (room.name + room.description).toLowerCase().includes(query.toLowerCase())),
  },
} as unknown as Campus)
const found = (query: string) => directory.search(query).map((room) => room.name + ' ' + room.description)

describe('the names on the signs', () => {
  it('replaces the drawing’s name and leaves every other room alone', () => {
    expect(directory.pick('07-216', '1')?.description).toBe('Canfor Winter Garden')
    expect(directory.get('rm-07-216')?.description).toBe('Canfor Winter Garden')
    expect(directory.pick('07-217', '1')).toBe(rooms[1])
    expect(directory.pick('07-216', '2')).toBeUndefined()
  })
  it('finds a room once by its sign, its old name or its number', () => {
    for (const query of ['winter garden', 'garden canfor', 'purpose hall', '07-216'])
      expect(found(query)).toEqual(['07-216 Canfor Winter Garden'])
    expect(found('free store')).toEqual(['06-348 Free Store'])
    expect(found('multi purpose')).toEqual(['07-216 Canfor Winter Garden', '07-217 Multi Purpose Lounge'])
  })
  it('labels the map in one or two lines', () => {
    expect(roomLabel('07-216', 'Multi Purpose Hall')).toEqual({ rank: 'landmark', text: 'Canfor\nWinter Garden' })
    expect(roomLabel('06-305', 'Meeting')).toEqual({ rank: 'room', text: 'Mountain Goat\n06-305' })
    for (const [number, sign] of roomSigns) {
      expect(number).toMatch(/^\d{2}-\d{3}[A-Z]?$/)
      expect(sign.label?.replace('\n', ' ') ?? sign.name).toBe(sign.name)
      expect(roomLabel(number, '').text.split('\n').length).toBeLessThan(3)
    }
  })
})

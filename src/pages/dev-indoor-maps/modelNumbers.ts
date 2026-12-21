import type { Campus, Floor, Place } from './campus'
import type { XY } from './walking'

// One connected office on the web cutaway. Only its existing entrance
// belongs to the public routing directory.
export const printingOffice = {
  name: 'Printing Office',
  entrance: '07-252',
  label: '07-253',
  numbers: ['07-249', '07-252', '07-253'],
}

// Exterior vestibules are searchable indoor places. An outdoor route needs
// its own checked trail connection in the entrance review.
export const exteriorVestibules = ['07-100', '08-156']
export const vestibuleDescription = 'Vestibule · Exterior entrance and exit'

// The public hallway still connects through the Rotunda. Its name is for orientation.
export const rotunda = '04-124'

// Stair numbers identify route connections. A stair may be recorded as
// "Unnamed area", and ordinary rooms such as the Plaza can contain stairs.
export const isStairNumber = (number: string) => /^\d{2}-S\d{3}[A-Z]?$/.test(number)

/** Display anchors on the visitor's own drawing, in millimetres. No routing keys. */
export type NumberPacket = {
  visitor: string
  numbers: [floor: Floor, number: string, x: number, y: number, z: number, alias?: string][]
}
export type ModelRoom = {
  floor: Floor
  number: string
  at: XY
  height: number
  alias?: string
  listed: boolean
}

export function modelRooms(packet: NumberPacket, expected: string, directory: Campus['directory']): ModelRoom[] {
  if (packet.visitor !== expected) throw Error('Recheck room numbers against the new visitor.')
  return packet.numbers
    .filter(([, number]) => !isStairNumber(number))
    .map(([floor, number, x, y, z, alias]) => ({
      floor,
      number,
      at: [x / 1000, z / 1000],
      height: y / 1000,
      alias,
      listed: !!directory.pick(number, floor),
    }))
}

const normalized = (input: string) => input.toUpperCase().replace(/[\s-]/g, '')

export function exactModelNumber(room: ModelRoom, query: string) {
  const key = normalized(query)
  return normalized(room.number) === key || (!!room.alias && normalized(room.alias) === key)
}

/** The ordinary directory already owns its destinations and all route searches. */
export function findModelRooms(rooms: ModelRoom[], query: string) {
  const key = normalized(query)
  if (!/^\d{2}[A-Z\d]/.test(key)) return []
  const matches = (number: string) => normalized(number).startsWith(key)
  return rooms.filter((r) => !r.listed && (matches(r.number) || (r.alias && matches(r.alias)))).slice(0, 8)
}

export function placeDescription(place: ModelRoom | Place) {
  const location = 'number' in place
  if (!location && place.floor === '1' && exteriorVestibules.includes(place.name)) return vestibuleDescription
  const description = location ? 'Map location only. Directions unavailable.' : place.description
  return place.floor === '1' && printingOffice.numbers.includes(location ? place.number : place.name)
    ? printingOffice.name + ' · ' + description
    : description
}

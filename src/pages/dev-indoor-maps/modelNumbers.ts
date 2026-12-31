import type { Campus, Floor, Place } from './campus'
import banks from './locker-banks.json?raw'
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

/** The orange rows on the 2020 NUGSS plans. Endpoints follow the centre of the row
 * in visitor metres. The printed range does not establish an order along it. */
export type LockerBank = {
  floor: Floor
  building: string
  range: string
  a: XY
  b: XY
  height: number
}

export type ModelRoom = {
  floor: Floor
  number: string
  at: XY
  height: number
  alias?: string
  listed: boolean
  locker?: LockerBank
}

const lockers = (JSON.parse(banks) as LockerBank[]).map<ModelRoom>((locker) => {
  const { a, b, floor, range, height } = locker
  return {
    number: 'Lockers ' + range,
    floor,
    at: [(a[0] + b[0]) / 2, (a[1] + b[1]) / 2],
    // Match the surrounding 60 cm cutaway, including the local slab offset.
    height: height + 0.6,
    listed: false,
    locker,
  }
})

export function modelRooms(packet: NumberPacket, expected: string, directory: Campus['directory']): ModelRoom[] {
  if (packet.visitor !== expected) throw Error('Recheck room numbers against the new visitor.')
  const rooms = packet.numbers
    .filter(([, number]) => !isStairNumber(number))
    .map<ModelRoom>(([floor, number, x, y, z, alias]) => ({
      floor,
      number,
      at: [x / 1000, z / 1000],
      height: y / 1000,
      alias,
      listed: !!directory.pick(number, floor),
    }))
  return rooms.concat(lockers)
}

const normalized = (input: string) => input.toUpperCase().replace(/[\s-]/g, '')

export function exactModelNumber(room: ModelRoom, query: string) {
  if (room.locker) {
    const term = query.trim().toLowerCase().replace(/\s/g, '').replace('-', '–')
    const number = term.replace(/^lockers?#?/, '')
    if (number === room.locker.range) return true
    // Require a prefix for a single number so building and room searches keep working.
    if (number === term || !/^\d+$/.test(number)) return false
    const [first, last] = room.locker.range.split('–').map(Number)
    return first <= Number(number) && Number(number) <= last
  }
  const key = normalized(query)
  return normalized(room.number) === key || (!!room.alias && normalized(room.alias) === key)
}

/** The ordinary directory already owns its destinations and all route searches. */
export function findModelRooms(rooms: ModelRoom[], query: string) {
  if (/^lockers?$/i.test(query.trim())) return rooms.filter((room) => room.locker)
  if (/^\s*locker|^\s*\d+\s*[-–]/i.test(query)) {
    const banks = rooms.filter((room) => room.locker && exactModelNumber(room, query))
    if (banks.length) return banks
  }
  const key = normalized(query)
  if (!/^\d{2}[A-Z\d]/.test(key)) return []
  const matches = (number: string) => normalized(number).startsWith(key)
  return rooms.filter((r) => !r.listed && (matches(r.number) || (r.alias && matches(r.alias)))).slice(0, 8)
}

/** `walkable` is for a place the map has only a location for, when directions lead to it all the same. */
export function placeDescription(place: ModelRoom | Place, walkable = false) {
  const location = 'number' in place
  const unreached = walkable ? '' : 'Directions unavailable.'
  if (location && place.locker) return ['Building ' + place.locker.building, unreached].filter(Boolean).join(' · ')
  if (!location && place.floor === '1' && exteriorVestibules.includes(place.name)) return vestibuleDescription
  const description = location ? unreached && 'Map location only. ' + unreached : place.description
  return place.floor === '1' && printingOffice.numbers.includes(location ? place.number : place.name)
    ? printingOffice.name + ' · ' + description
    : description
}

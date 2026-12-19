import type { Campus, Floor } from './campus'
import type { XY } from './walking'

// One connected office on the web cutaway. Only its existing entrance
// belongs to the public routing directory.
export const printingOffice = {
  name: 'Printing Office',
  entrance: '07-252',
  label: '07-253',
  numbers: ['07-249', '07-252', '07-253'],
}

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
  return packet.numbers.map(([floor, number, x, y, z, alias]) => ({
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

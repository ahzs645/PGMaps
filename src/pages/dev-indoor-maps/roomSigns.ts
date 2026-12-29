/**
 * What the signs on campus call a room, where the drawings say something else. Shared with PGMaps
 * Field, so it imports nothing of the page. No DOM.
 */
import signs from './room-names.json'
import studyRooms from './study-rooms.json'

export type RoomSign = {
  name: string
  rank: 'landmark' | 'room'
  /** The map's one or two lines, where the name is too long for one. */
  label?: string
  /** Say the room number under the name: people are told these rooms by number. */
  number?: boolean
}

export const roomSigns = new Map<string, RoomSign>([
  ...studyRooms.rooms.map(({ room, name }): [string, RoomSign] => [
    room,
    { name, rank: 'room', number: true, ...(name.length > 20 && { label: name.replace(/ (?=Room)/, '\n') }) },
  ]),
  ...Object.entries(signs as Record<string, RoomSign>),
])

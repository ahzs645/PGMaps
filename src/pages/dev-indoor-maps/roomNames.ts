/**
 * What the signs on campus call a room, where the drawings say something else. The packaged list of
 * rooms keeps its own words, so both find the room. Shared with PGMaps Field. No DOM.
 */
import type { Campus, Place } from './campus'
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

const named = (place: Place): Place => {
  const sign = roomSigns.get(place.name)
  return sign ? { ...place, description: sign.name } : place
}

/** The rooms by the names on their doors. Search takes the old names too. */
export function withRoomNames(campus: Campus): Campus {
  const { directory, floors } = campus
  const signed = () =>
    Array.from(roomSigns.keys()).flatMap((number) => {
      for (const floor of floors) {
        const place = directory.pick(number, floor)
        if (place) return [named(place)]
      }
      return []
    })
  return {
    ...campus,
    directory: {
      count: directory.count,
      get: (key) => {
        const place = directory.get(key)
        return place && named(place)
      },
      pick: (number, floor) => {
        const place = directory.pick(number, floor)
        return place && named(place)
      },
      search(query, limit) {
        const found = directory.search(query, limit).map(named)
        const words = query.trim().toLowerCase().split(/\s+/)
        if (query.trim().length < 3) return found
        const more = signed().filter(
          (place) =>
            words.every((word) => place.description.toLowerCase().includes(word)) &&
            !found.some((other) => other.key === place.key),
        )
        return [...more, ...found].slice(0, limit)
      },
    },
  }
}

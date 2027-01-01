import { greatest, group, groups } from 'd3'
import type { StatPlace } from '../campusStatsTypes'
import { roomId, roomNumber, type Reached } from '../campusStatsView'
import { storeyName, venueOf } from '../mapFloors'

/** The campus map shares a floor scale across the main building. The two other venues use their own levels. */
export function roomNumbers(places: readonly StatPlace[], reached: readonly Reached[] = []) {
  const walks = new Map(reached.map((row) => [roomId(row.room), row]))
  const rooms = places.flatMap((room) => {
    const number = roomNumber(room)
    if (!number || venueOf(room.storey) !== 'main') return []
    // Read the first character literally. Keep leading zeros, letter suffixes and combined labels intact.
    const first = /^\d{2}-([B0-9])/.exec(number)?.[1]
    const id = roomId(room)
    return first ? [{ room, number, first, id, walk: walks.get(id), flow: room.building + '/' + room.storey }] : []
  })
  rooms.sort((a, b) => a.number.localeCompare(b.number))
  const order = (key: string) => (key === 'B' ? -1 : Number(key))
  const prefixes = groups(rooms, (r) => r.first)
    .map(([first, entries]) => {
      const flows = groups(entries, (r) => r.flow).map(([id, matches]) => {
        const { building, storey } = matches[0].room
        return { id, from: building + '-' + first + '…', to: storey, value: matches.length, matches }
      })
      const floors = [...new Set(flows.map((f) => f.to))].sort((a, b) => order(b) - order(a))
      return { first, entries, flows, floors }
    })
    .sort((a, b) => order(a.first) - order(b.first))
  // Open on the character that appears on the most floors.
  const initial = [...prefixes].sort(
    (a, b) => b.floors.length - a.floors.length || b.entries.length - a.entries.length,
  )[0]
  const options = rooms.map(({ id, number, room }) => ({
    value: id,
    label: number + ' · ' + storeyName(room.storey),
    selectedLabel: number,
  }))
  // Prefer examples where using the same number in a different building would change the walk most.
  type Entry = (typeof rooms)[number]
  const bySuffix = group(rooms, (r) => r.number.slice(3))
  const difference = (a: Entry, b?: Entry) => (a.walk && b?.walk ? Math.abs(a.walk.metres - b.walk.metres) : NaN)
  const otherFloor = (entry: Entry) => {
    const others = bySuffix
      .get(entry.number.slice(3))!
      .filter((r) => r.room.storey !== entry.room.storey && r.room.building !== entry.room.building)
    return greatest(others, (r) => difference(entry, r)) ?? others[0]
  }
  const example = (entries: Entry[]) =>
    greatest(entries, (r) => difference(r, otherFloor(r))) ?? entries.find((r) => r.walk) ?? entries[0]
  return { rooms, prefixes, initial, options, otherFloor, example }
}

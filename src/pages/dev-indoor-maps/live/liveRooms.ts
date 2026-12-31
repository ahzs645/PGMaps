/** What the modes do with a room: its name, its fill on the map, its outline, and whether a press was on it. */
import type { StatPlace } from '../campusStatsTypes'
import type { RoomTint } from '../campusStatsView'
import { youColour } from './liveColours'
import type { LivePress } from './LiveMap'
import type { LivePicture } from './livePaint'

/** The drawing's own name for a room. */
const drawnId = ({ number, key }: StatPlace) => number ?? key
export const numberOf = ({ number, name }: StatPlace) => number ?? name

export function fillsOf(rooms: Iterable<readonly [room: StatPlace, colour: string]>): RoomTint {
  const floors = new Map<StatPlace['storey'], Map<string, string>>()
  for (const [room, colour] of rooms) {
    const fills = floors.get(room.storey) ?? new Map<string, string>()
    floors.set(room.storey, fills.set(drawnId(room), colour))
  }
  return floors
}
/** The one chosen room, picked out. */
export const outlineOf = (room: StatPlace): LivePicture => ({
  rooms: [{ storey: room.storey, id: drawnId(room), at: room.at, colour: youColour, label: numberOf(room) }],
})
/** Whether a press was on this room. One on a hallway is on none. */
export const pressedOn = (press: LivePress, room: StatPlace) =>
  'point' in press && press.room !== undefined && room.storey === press.point.storey && drawnId(room) === press.room

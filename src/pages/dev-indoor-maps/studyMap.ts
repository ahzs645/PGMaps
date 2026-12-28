/** The Library's study rooms on the floors, by when they are free, on the web and in PGMaps Field. No DOM. */
import type { ClockTime, RoomTimes } from './libraryFeed'
import type { Storey } from './mapFloors'
import type { IndoorLegendEntry } from './presentation'
import type { RoomLabel } from './roomLabels'
import { roomStatus, studyRooms, timeText, type RoomState } from './studyRooms.ts'

const light = { free: '#7fcf9b', soon: '#cfe8b4', later: '#f1cf9b', none: '#c9cdd3', unknown: '#b9cbe4' }
const night: typeof light = {
  free: '#2f8a55',
  soon: '#627f3a',
  later: '#94682a',
  none: '#454b54',
  unknown: '#46618a',
}

/** A colour for each room, its name with when it is free, and how many are. */
export function studyMap(data: RoomTimes | undefined, now: ClockTime, dark: boolean) {
  const colours = dark ? night : light
  const tint = new Map<Storey, Map<string, string>>()
  const named = new Map<string, RoomLabel>()
  for (const { id, room, name, seats } of studyRooms) {
    const { state, next } = roomStatus(data?.rooms[id], now)
    const storey: Storey = room.startsWith('05-3') ? '3' : '2'
    if (!tint.has(storey)) tint.set(storey, new Map())
    tint.get(storey)!.set(room, colours[state])
    const short = name.replace(/^Assistive Technology /, '').replace(/^Study /, '')
    const line =
      state === 'free' ? 'to ' + timeText(next![1]) : state === 'soon' ? 'from ' + timeText(next![0]) : seats + ' seats'
    named.set(room, { rank: 'landmark', text: short + '\n' + line })
  }
  const area = (id: keyof typeof colours, label: string): IndoorLegendEntry => ({
    id: 'study-' + id,
    label,
    colour: colours[id],
    symbol: 'area',
  })
  const legend = data
    ? [
        area('free', 'Free now'),
        area('soon', 'Free within 30 minutes'),
        area('later', 'Free later today'),
        area('none', 'No free times today'),
      ]
    : [area('unknown', 'Study room')]
  // Zoomed out, the rooms are too small to read, so the building says it for them.
  const count = (wanted: RoomState) =>
    studyRooms.filter(({ id }) => data && roomStatus(data.rooms[id], now).state === wanted).length
  const free = count('free')
  const words = !data
    ? studyRooms.length + ' study rooms'
    : free
      ? free + (free === 1 ? ' room' : ' rooms') + ' free'
      : count('soon')
        ? count('soon') + ' free soon'
        : 'None free now'
  return { tint, named, legend, notes: new Map([['05', words]]) }
}

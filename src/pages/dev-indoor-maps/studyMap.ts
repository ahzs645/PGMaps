/** The Library's study rooms on the floors, by when they are free, on the web and in PGMaps Field. No DOM. */
import type { Storey } from './indoorLevels'
import type { IndoorLegendEntry } from './presentation'
import type { RoomLabel } from './roomLabels'
import { roomStatus, studyRooms, timeText, type studyVisit } from './studyRooms.ts'

const light = {
  free: '#7fcf9b',
  soon: '#cfe8b4',
  later: '#f1cf9b',
  none: '#c9cdd3',
  unknown: '#b9cbe4',
  other: '#ebeef0',
}
const night: typeof light = {
  free: '#2f8a55',
  soon: '#627f3a',
  later: '#94682a',
  none: '#454b54',
  unknown: '#46618a',
  other: '#30363e',
}

/** A colour for each room, its name with when it is free, and how many are. */
export function studyMap(visit: ReturnType<typeof studyVisit>, dark: boolean) {
  const { times, now, groups, timed } = visit
  const listed = new Map(
    groups.flatMap(({ state, rooms }) => rooms.map(({ room, when }) => [room.id, { state, when }] as const)),
  )
  const colours = dark ? night : light
  const tint = new Map<Storey, Map<string, string>>()
  const named = new Map<string, RoomLabel>()
  for (const { id, room, name, seats } of studyRooms) {
    const match = listed.get(id)
    // A room can be free right now but fail the requested length, arrival time or seat filter.
    const state = match?.state ?? 'other'
    const storey: Storey = room.startsWith('05-3') ? '3' : '2'
    if (!tint.has(storey)) tint.set(storey, new Map())
    tint.get(storey)!.set(room, colours[state])
    if (!match) continue
    const { next } = roomStatus(times?.rooms[id], now)
    const short = name.replace(/^Assistive Technology /, '').replace(/^Study /, '')
    const line = timed
      ? match.when
      : state === 'free'
        ? 'to ' + timeText(next![1])
        : state === 'soon'
          ? 'from ' + timeText(next![0])
          : seats + ' seats'
    named.set(room, { rank: 'landmark', text: short + '\n' + line })
  }
  const area = (id: keyof typeof colours, label: string): IndoorLegendEntry => ({
    id: 'study-' + id,
    label,
    colour: colours[id],
    symbol: 'area',
  })
  const legend = !times
    ? [area('unknown', 'Study room')]
    : timed
      ? [area('free', 'Fits your visit')]
      : [
          area('free', 'Free now'),
          area('soon', 'Free within 30 minutes'),
          area('later', 'Free later today'),
          area('none', 'No free times today'),
        ]
  if (listed.size < studyRooms.length) legend.push(area('other', 'Other study rooms'))
  if (times && groups.some(({ state }) => state === 'unknown')) legend.push(area('unknown', 'Availability unknown'))
  return { tint, named, legend, notes: new Map([['05', visit.note]]) }
}

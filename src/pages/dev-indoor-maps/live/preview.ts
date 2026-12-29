/** Shared between the live building view and Field. No simulated values enter visitor routing or library times. */
import type { CampusStats } from '../campusStatsTypes'
import { buildings, type LiveBuilding } from './buildings'
import { liveViews } from './liveCamera'
import { scenarios, storyOf, type Story } from './scenario'
import { DAY } from './day'
import { bookableRooms, bookingsOf, devicesOf, roomReading, roomsIn, temperatureOf } from './simulate'

export const liveModes = [
  { id: 'doors', label: 'Doors' },
  { id: 'rooms', label: 'Rooms' },
  { id: 'offices', label: 'Offices' },
  { id: 'building', label: 'Building' },
  { id: 'cameras', label: 'Cameras' },
  { id: 'people', label: 'People' },
  { id: 'safety', label: 'Safety' },
  { id: 'work', label: 'Work orders' },
  { id: 'feed', label: 'Live feed' },
] as const
export type ModeId = (typeof liveModes)[number]['id']

export function liveSelection(params: URLSearchParams) {
  const building = buildings.find((b) => b.id === params.get('building')) ?? buildings[0]
  const floor = building.floors.find((f) => f === params.get('floor')) ?? building.start
  const scenario = scenarios.find((s) => s.id === params.get('scenario')) ?? scenarios[0]
  const view = liveViews.find((v) => v === params.get('look')) ?? '3d'
  const mode = liveModes.find((m) => m.id === params.get('mode'))?.id ?? 'doors'
  const minute = Number(params.get('minute'))
  const at =
    Number.isInteger(minute) && minute >= DAY.from && minute <= DAY.to && minute % 5 === 0 ? minute : scenario.at
  return { building, floor, scenario, view, mode, at }
}

/** One selection on either screen. Changing building or scenario resets only dependent choices. */
export function liveQuery(
  query: string,
  change: Partial<Record<'building' | 'floor' | 'look' | 'mode' | 'scenario' | 'minute', string>> = {},
) {
  const params = new URLSearchParams(query)
  if (change.building) params.delete('floor')
  if (change.scenario) params.delete('minute')
  for (const [key, value] of Object.entries(change)) if (value) params.set(key, value)
  const { building, floor, scenario, view, mode, at } = liveSelection(params)
  return new URLSearchParams({
    building: building.id,
    floor,
    scenario: scenario.id,
    look: view,
    mode,
    minute: String(at),
  }).toString()
}

export const bookingList = (stats: CampusStats, building: LiveBuilding, story: Story) =>
  new Map(bookableRooms(stats, building).map((room) => [room, bookingsOf(room, story.id === 'busy')]))

export function buildingReadings(
  stats: CampusStats,
  building: LiveBuilding,
  story: Story,
  at: number,
  booked = bookingList(stats, building, story),
) {
  return roomsIn(stats, building).map((room) => {
    const bookings = booked.get(room)
    const reading = bookings && roomReading(bookings, at, story)
    const people = reading && (reading.now?.people ?? 0)
    return { room, people, reading, degrees: temperatureOf(room, at, people, story) }
  })
}
export function buildingTotals(rows: ReturnType<typeof buildingReadings>) {
  const measured = rows.length ? rows.reduce((sum, r) => sum + r.degrees, 0) / rows.length : undefined
  return {
    average: measured === undefined ? 'No readings' : measured.toFixed(1) + ' °C',
    people: rows.reduce((sum, r) => sum + (r.people ?? 0), 0),
    busy: rows.filter((row) => row.reading?.state === 'busy').length,
    inUse: rows.filter((row) => row.people).length,
    bookable: rows.filter((row) => row.reading).length,
  }
}

/** Field receives aggregate values for the selected floor or stack, without office assignments or tracks. */
export function simulatedPreview(stats: CampusStats, query: string) {
  const { building, scenario, floor, at, view } = liveSelection(new URLSearchParams(query))
  const story = storyOf(stats, building, scenario.id)
  const levels = view === 'stacked' ? building.floors : [floor]
  const rows = buildingReadings(stats, building, story, at).filter((r) => levels.includes(r.room.storey))
  const devices = levels.flatMap((level) => devicesOf(stats, level, at, story))
  return { ...buildingTotals(rows), devices: devices.length, offline: devices.filter((d) => !d.online).length }
}
export type Simulation = ReturnType<typeof simulatedPreview>

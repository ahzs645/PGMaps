/** A day of made-up messages from locks, sensors and room counters, worked out from the same readings the map shows. */
import type { CampusStats, StatPoint } from '../campusStatsTypes'
import type { LiveBuilding } from './buildings'
import { during, near, type Story } from './scenario'
import { chance, DAY, type Minutes } from './day'
import {
  bookableRooms,
  bookingsOf,
  devicesOf,
  doorReading,
  forcedDoor,
  roomReading,
  roomsIn,
  temperatureOf,
  type LiveDoorPlace,
} from './simulate'

export const feedKinds = ['lock', 'sensor', 'people', 'alarm'] as const
export type FeedKind = (typeof feedKinds)[number]
export interface FeedEvent extends StatPoint {
  id: string
  time: Minutes
  kind: FeedKind
  what: string
  where: string
  /** Something to look into. */
  bad?: boolean
}
const doorWords = { open: 'Opened', closed: 'Closed', locked: 'Locked' }

const script: Partial<Record<Story['id'], [after: Minutes, what: string, bad?: boolean][]>> = {
  fire: [
    [0, 'Smoke detected', true],
    [1, 'Alarm sounding, doors released', true],
    [4, 'Fire crew called', true],
    [11, 'Fire crew at the door'],
    [27, 'Source found: burnt food'],
    [40, 'All clear, building open again'],
  ],
  power: [
    [0, 'Mains power lost', true],
    [1, 'Emergency lights on', true],
    [18, 'Electrician on the way'],
    [90, 'Power back'],
  ],
  cold: [
    [0, 'Heating pump stopped', true],
    [65, 'Technician on the way'],
    [240, 'Waiting for a part', true],
    [595, 'Pump running again'],
  ],
  forced: [
    [0, 'Door forced open', true],
    [1, 'Movement in the hallway', true],
    [4, 'Security guard sent'],
    [12, 'Guard at the door'],
    [20, 'Door shut and locked'],
  ],
}

export function feedOf(
  stats: CampusStats,
  building: LiveBuilding,
  doors: readonly LiveDoorPlace[],
  story: Story,
): FeedEvent[] {
  const events: FeedEvent[] = []
  const say = (kind: FeedKind, time: Minutes, where: string, what: string, point: StatPoint, bad = false) =>
    events.push({
      id: `${kind}/${time}/${events.length}`,
      time,
      kind,
      what,
      where,
      bad,
      storey: point.storey,
      at: point.at,
    })

  // Every outside door, and one in twenty of the others: all of them would drown the rest.
  const forced = forcedDoor(doors, story)
  for (const door of doors.filter(({ key, outside }) => outside || chance('in the feed', key) < 0.05)) {
    let last = doorReading(door, DAY.from, story, forced).status
    for (let time: Minutes = DAY.from + 3; time <= DAY.to; time += 1 + Math.floor(chance('step', door.key) * 7)) {
      const { status } = doorReading(door, time, story, forced)
      if (status === last) continue
      const alone = door.key === forced && during(story, time)
      // The script says it for the forced one.
      if (!alone) say('lock', time, door.label, doorWords[status], door)
      last = status
    }
  }
  for (const room of bookableRooms(stats, building)) {
    const bookings = bookingsOf(room, story.id === 'busy')
    const where = room.number ?? room.name
    let last = roomReading(bookings, DAY.from, story).now
    for (let time: Minutes = DAY.from; time <= DAY.to; time += 5) {
      const { now } = roomReading(bookings, time, story)
      if (now === last) continue
      say('people', time, where, now ? `${now.what} started, ${now.people} people` : 'Room empty', room)
      last = now
    }
  }
  const warm = (degrees: number) => (degrees < 18 ? 'cold' : degrees >= 25 ? 'warm' : 'fine')
  for (const room of roomsIn(stats, building).filter(
    (r) => near(story, r) || chance('watched', r.storey, r.key) < 0.3,
  )) {
    let last = warm(temperatureOf(room, DAY.from, 0, story))
    for (let time: Minutes = DAY.from; time <= DAY.to; time += 15) {
      const degrees = temperatureOf(room, time, 0, story)
      const now = warm(degrees)
      if (now === last) continue
      const words = now === 'fine' ? 'Back in range' : `Too ${now}`
      say('sensor', time, room.number ?? room.name, `${words}, ${degrees.toFixed(1)} °C`, room, now !== 'fine')
      last = now
    }
  }
  if (story.id === 'power')
    for (const storey of building.floors) {
      const before = devicesOf(stats, storey, story.from - 1, story)
      const off = new Set(devicesOf(stats, storey, story.from, story).flatMap((d) => (d.online ? [] : [d.id])))
      for (const device of before)
        if (device.online && off.has(device.id)) {
          say('sensor', story.from, device.name, 'Stopped answering', device, true)
          say('sensor', story.to, device.name, 'Answering again', device)
        }
    }
  const { place } = story
  if (place)
    for (const [after, what, bad] of script[story.id] ?? [])
      say('alarm', story.from + after, place.number ?? place.name, what, place, bad)
  // The latest first, and the scenario's own words before what follows from them.
  return events.sort((a, b) => b.time - a.time || Number(b.kind === 'alarm') - Number(a.kind === 'alarm'))
}

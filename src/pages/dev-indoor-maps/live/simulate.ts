/**
 * Made-up readings for the live view of the campus (`/dev/indoor-maps/live`): what doors, rooms, devices and work
 * orders would say if the buildings had a feed. UNBC has none here, so every value comes from a place's own key and
 * the time chosen on the page, and is the same on each visit. Nothing in this file is a fact about UNBC. No DOM, no
 * clock and no random numbers.
 */
import type { CampusStats, StatPlace, StatPoint } from '../campusStatsTypes'
import { type Storey } from '../mapFloors'
import type { XY } from '../walking'
import type { LiveBuilding } from './buildings'
import { during, emptied, near, unpowered, type Story } from './scenario'

/** A steady number from 0 up to 1 for a name. */
export function chance(...parts: (string | number)[]) {
  let hash = 0x811c9dc5
  for (const char of parts.join('|')) hash = Math.imul(hash ^ char.charCodeAt(0), 0x01000193)
  // Names that differ only at the end would otherwise be close together.
  hash = Math.imul(hash ^ (hash >>> 15), 0x2c1b3c6d)
  hash = Math.imul(hash ^ (hash >>> 12), 0x297a2d39)
  return ((hash ^ (hash >>> 15)) >>> 0) / 2 ** 32
}
const pick = <T>(list: readonly T[], ...parts: (string | number)[]) => list[Math.floor(chance(...parts) * list.length)]
/** So many of a list, spread through it by their names. */
const some = <T>(list: readonly T[], count: number, key: (item: T) => string, salt: string) =>
  [...list].sort((a, b) => chance(salt, key(a)) - chance(salt, key(b))).slice(0, count)

const idOf = ({ storey, key }: StatPlace) => storey + '/' + key

/** Minutes after midnight. */
export type Minutes = number
export const DAY = { from: 7 * 60, to: 22 * 60 } as const
export const clockText = (minutes: Minutes) =>
  Math.floor(minutes / 60) + ':' + String(Math.floor(minutes % 60)).padStart(2, '0')

// Doors

export const doorStates = ['open', 'closed', 'locked'] as const
export type DoorStatus = (typeof doorStates)[number]
/** As much of a door as its readings go by. */
export interface LiveDoorPlace {
  key: string
  label: string
  storey: Storey
  at: XY
  outside: boolean
}
export interface DoorReading {
  status: DoorStatus
  lock: string
  battery?: number
  checked: number
}
const NIGHT = [7 * 60 + 15, 21 * 60] as const
export function doorReading(
  { key, outside, at: point }: Pick<LiveDoorPlace, 'key' | 'outside' | 'at'>,
  at: Minutes,
  story: Story,
  forced?: string,
): DoorReading {
  const lock = pick(outside ? ['Card reader', 'Electric strike'] : ['Card reader', 'Key', 'Keypad'], 'lock', key)
  // Each door changes in its own time, some every half hour and some hardly at all.
  const turn = Math.floor((at + 240 * chance('turn', key)) / (30 + 210 * chance('pace', key)))
  const roll = chance('door', key, turn)
  const [open, closed] = outside ? [0.35, 0.85] : [0.3, 0.72]
  let status: DoorStatus = roll < open ? 'open' : roll < closed ? 'closed' : 'locked'
  if (at < NIGHT[0] || at >= NIGHT[1]) status = 'locked'
  // An alarm shuts every door and unlocks it. Without power a lock that needs it lets go.
  else if (story.id === 'fire' && during(story, at)) status = outside ? 'open' : 'closed'
  else if (lock !== 'Key' && status === 'locked' && unpowered(story, at, { at: point })) status = 'closed'
  if (key === forced && story.id === 'forced' && during(story, at)) status = 'open'
  return {
    status,
    lock,
    battery: lock === 'Key' ? undefined : 8 + Math.round(chance('battery', key) * 92),
    checked: 1 + Math.floor(chance('checked', key) * 180),
  }
}
/** The outside door that a forced-door scenario is about: the closest one to its place. */
export function forcedDoor(doors: readonly LiveDoorPlace[], { id, place }: Story) {
  if (id !== 'forced' || !place) return undefined
  const far = ({ at, storey }: LiveDoorPlace) => away(at, place.at) + (storey === place.storey ? 0 : 1000)
  return doors.filter(({ outside }) => outside).sort((a, b) => far(a) - far(b))[0]?.key
}

// Rooms

const booked =
  /classroom|seminar|lecture theatre|group study|study room|meeting|computer lab|project room|gymnasium|field house|squash court|workout studio|(pbl|tutor|group) room|board ?room|multi ?purpose/i
export const roomsIn = (stats: Pick<CampusStats, 'rooms'>, { floors }: Pick<LiveBuilding, 'floors'>) =>
  stats.rooms.filter(({ storey }) => floors.includes(storey))
/** Rooms people book in a building. Offices are not among them. */
export const bookableRooms = (stats: Pick<CampusStats, 'rooms'>, building: Pick<LiveBuilding, 'floors'>) =>
  roomsIn(stats, building).filter(({ name }) => booked.test(name))

export interface Booking {
  from: Minutes
  to: Minutes
  what: string
  people: number
}
const seatsOf = ({ name }: StatPlace) =>
  /lecture theatre|gymnasium|field house/i.test(name) ? 160 : /classroom|multi ?purpose|computer/i.test(name) ? 36 : 10
export function bookingsOf(room: StatPlace, full = false): Booking[] {
  const key = idOf(room)
  const taught = /classroom|lecture|seminar|computer/i.test(room.name)
  const found: Booking[] = []
  const sport = /gym|field house|squash|studio/i.test(room.name)
  let at: Minutes = 8 * 60 + (full ? 0 : 30 * Math.floor(chance('first', key) * 5))
  for (let i = 0; at < 21 * 60; i++) {
    const length = taught ? pick([50, 80, 80, 110], 'long', key, i) : pick([30, 60, 60, 90], 'long', key, i)
    found.push({
      from: at,
      to: at + length,
      what: taught
        ? 'Class'
        : sport
          ? pick(['Drop-in', 'Practice', 'Fitness class'], 'what', key, i)
          : pick(['Meeting', 'Study group', 'Meeting'], 'what', key, i),
      people: Math.max(
        2,
        Math.round(
          seatsOf(room) * (full ? 0.9 + 0.1 * chance('people', key, i) : 0.25 + 0.7 * chance('people', key, i)),
        ),
      ),
    })
    // On the half hour again, after a break that is longer in the evening.
    const free = full ? 0 : pick(at > 17 * 60 ? [60, 120, 180] : [0, 30, 60, 90], 'free', key, i)
    at = Math.ceil((at + length) / 30) * 30 + free
  }
  return found
}
export const roomStates = ['free', 'soon', 'busy'] as const
export type RoomUse = (typeof roomStates)[number]
/** How long before a booking a room counts as starting soon. */
export const SOON = 30
export interface RoomReading {
  state: RoomUse
  now?: Booking
  next?: Booking
}
export function roomReading(bookings: readonly Booking[], at: Minutes, story?: Story): RoomReading {
  if (story && emptied(story, at))
    return { state: 'free', next: story.id === 'fire' ? bookings.find(({ from }) => from >= story.to) : undefined }
  const now = bookings.find(({ from, to }) => from <= at && at < to)
  const next = bookings.find(({ from }) => from > at)
  return { state: now ? 'busy' : next && next.from - at <= SOON ? 'soon' : 'free', now, next }
}

/** Degrees Celsius: cooler in the morning, warmer with people in it, and now and then a fault. */
export function temperatureOf(room: StatPlace, at: Minutes, people = 0, story?: Story) {
  const key = idOf(room)
  const fault = chance('fault', key)
  const own = (chance('warmth', key) - 0.5) * 2.4 + (fault < 0.012 ? -4.5 : fault > 0.985 ? 4.5 : 0)
  const day = 1.1 * Math.sin(((at - 9 * 60) / (12 * 60)) * Math.PI)
  return Math.round(10 * (20.8 + own + day + Math.min(1.5, people / 40) - (story ? lost(story, room, at) : 0))) / 10
}
/** Degrees a room has lost without heat, and gets back once there is some again. */
function lost(story: Story, room: StatPlace, at: Minutes) {
  if ((story.id !== 'cold' && story.id !== 'power') || !near(story, room) || at < story.from) return 0
  const [most, hours] = story.id === 'cold' ? [10.5, 3.5] : [4, 3]
  const after = (minutes: number) => most * (1 - Math.exp(-minutes / 60 / hours))
  return during(story, at) ? after(at - story.from) : after(story.to - story.from) * Math.exp((story.to - at) / 60)
}

// Offices

export const officeStates = ['in', 'meeting', 'out'] as const
export type OfficeState = (typeof officeStates)[number]
/** One made-up person's day. They have a number for a name, so that nobody can take them for whoever has the office. */
export interface OfficeDay {
  room: StatPlace
  person: string
  /** Undefined for a day away. */
  here?: readonly [from: Minutes, to: Minutes]
  meetings: readonly (readonly [from: Minutes, to: Minutes])[]
}
export const officesIn = (stats: Pick<CampusStats, 'rooms'>, building: Pick<LiveBuilding, 'floors'>): OfficeDay[] =>
  roomsIn(stats, building)
    .filter(({ name }) => /office/i.test(name))
    .map((room, i) => {
      const key = idOf(room)
      const roll = (what: string) => chance('office', what, key)
      const from = 8 * 60 + 15 * Math.floor(roll('from') * 7)
      const first = from + 45 + 15 * Math.floor(roll('first') * 6)
      const second = 13 * 60 + 15 * Math.floor(roll('second') * 8)
      return {
        room,
        person: 'Person ' + String(i + 1).padStart(3, '0'),
        here: roll('away') < 0.24 ? undefined : [from, 15 * 60 + 30 + 15 * Math.floor(roll('to') * 9)],
        meetings: [
          [first, first + (roll('long') < 0.5 ? 30 : 60)],
          [second, second + 60],
        ],
      }
    })
export function officeState({ here, meetings }: OfficeDay, at: Minutes, story: Story): OfficeState {
  if (!here || at < here[0] || at >= here[1] || emptied(story, at)) return 'out'
  return meetings.some(([from, to]) => at >= from && at < to) ? 'meeting' : 'in'
}

// Devices

export type DeviceKind = 'sensor' | 'access-point' | 'camera' | 'screen'
export interface Device extends StatPoint {
  id: string
  kind: DeviceKind
  name: string
  online: boolean
  /** A camera looks along a hallway of the walking network. */
  sight?: Sight
  /** What it says, as rows of a list. */
  facts: [label: string, value: string][]
  /** The access point a sensor or a screen is joined to. */
  via?: string
}
const away = ([x, z]: XY, [u, v]: XY) => Math.hypot(x - u, z - v)
const SHOWS = ['Class changes', 'Campus events', 'Weather and roads', 'Library hours', 'Welcome to UNBC']

/** A set of devices for one floor. They stand at real rooms and doors, which are only places to put them. */
export function devicesOf(stats: CampusStats, storey: Storey, at: Minutes, story: Story): Device[] {
  const small = storey === 'B' || storey.length > 1
  const here = (list: readonly StatPlace[]) => list.filter((p) => p.storey === storey)
  const numbered = (kind: string, i: number) => `${kind} ${storey}-${String(i + 1).padStart(2, '0')}`
  const points = spread([...here(stats.targets('washroom')), ...here(stats.targets('lift'))], small ? 1 : 5)
  const list: Device[] = points.map((place, i) => ({
    id: `${storey}/access-point/${i}`,
    kind: 'access-point',
    name: numbered('Access point', i),
    storey,
    at: place.at,
    online: !unpowered(story, at, place),
    facts: [['Clients', String(4 + Math.floor(chance('clients', idOf(place), Math.floor(at / 30)) * 60))]],
  }))
  const joined = (at: XY) =>
    list
      .filter((d) => d.kind === 'access-point' && d.online)
      .reduce<Device | undefined>((best, d) => (!best || away(d.at, at) < away(best.at, at) ? d : best), undefined)?.id
  const rooms = here(stats.rooms)
  some(rooms, small ? 3 : 14, idOf, 'sensor').forEach((room, i) => {
    const key = idOf(room)
    const online = chance('sensor online', key) > 0.08 && !unpowered(story, at, room)
    list.push({
      id: `${storey}/sensor/${i}`,
      kind: 'sensor',
      name: numbered('Sensor', i),
      storey,
      at: room.at,
      online,
      via: online ? joined(room.at) : undefined,
      facts: [
        ['Temperature', temperatureOf(room, at, 0, story).toFixed(1) + ' °C'],
        ['Humidity', 24 + Math.round(chance('humidity', key) * 22) + ' %'],
        ['CO₂', 430 + Math.round(chance('co2', key, Math.floor(at / 30)) * 620) + ' ppm'],
        ['Battery', 10 + Math.round(chance('sensor battery', key) * 90) + ' %'],
      ],
    })
  })
  camerasOf(stats, storey).forEach(({ key, sight }, i) => {
    list.push({
      id: `${storey}/camera/${i}`,
      kind: 'camera',
      name: numbered('Camera', i),
      storey,
      at: sight.from,
      online: chance('camera online', key) > 0.1 && !unpowered(story, at, { at: sight.from }),
      sight,
      facts: [
        ['Picture', pick(['1920 × 1080', '2560 × 1440', '3840 × 2160'], 'picture', key)],
        ['Angle of view', FIELD_OF_VIEW + '°'],
      ],
    })
  })
  spread(
    rooms.filter(({ name }) => /reception|atrium|lounge|coffee|lecture|computer lab|service|plaza|kitchen/i.test(name)),
    small ? 1 : 4,
  ).forEach((place, i) => {
    const key = idOf(place)
    const online = chance('screen online', key) > 0.12 && !unpowered(story, at, place)
    list.push({
      id: `${storey}/screen/${i}`,
      kind: 'screen',
      name: numbered('Screen', i),
      storey,
      at: place.at,
      online,
      via: online ? joined(place.at) : undefined,
      facts: [
        ['Playing', online ? pick(SHOWS, 'shows', key, Math.floor(at / 15)) : 'Nothing'],
        ['Signal', online ? -40 - Math.round(chance('signal', key) * 35) + ' dBm' : 'None'],
      ],
    })
  })
  return list
}
export const FIELD_OF_VIEW = 74

/** So many of the places, each as far as can be from those already taken. */
export function spread<T extends { at: XY }>(places: readonly T[], count: number): T[] {
  const taken: T[] = places.slice(0, Math.min(1, count))
  while (taken.length < Math.min(count, places.length)) {
    let best: T | undefined
    let most = 0
    for (const place of places) {
      const least = Math.min(...taken.map((t) => away(t.at, place.at)))
      if (least > most) [best, most] = [place, least]
    }
    if (!best) break
    taken.push(best)
  }
  return taken
}

// Work orders

export const priorities = ['urgent', 'soon', 'routine'] as const
export type Priority = (typeof priorities)[number]
export interface WorkOrder {
  id: string
  place: StatPlace
  what: string
  priority: Priority
  /** Minutes of work once there. */
  takes: number
}
const jobs: [string, Priority][] = [
  ['Water under the sink', 'urgent'],
  ['Door does not latch', 'urgent'],
  ['Room too warm', 'soon'],
  ['Projector has no picture', 'soon'],
  ['Light flickers', 'routine'],
  ['Replace air filter', 'routine'],
  ['Loose ceiling tile', 'soon'],
  ['Battery low in card reader', 'routine'],
]
const extra: Partial<Record<Story['id'], string>> = {
  fire: 'Reset the fire alarm',
  power: 'Find the tripped breaker',
  cold: 'Heating pump has stopped',
  forced: 'Repair the forced door',
}
export function workOrders(stats: CampusStats, { floors }: Pick<LiveBuilding, 'floors'>, story: Story): WorkOrder[] {
  // A room the walking network does not join to the rest would never be visited.
  const reached = stats
    .field('exit', 'walk')
    .flatMap(({ room, metres }) =>
      floors.includes(room.storey) && room.storey !== 'B' && metres !== undefined ? [room] : [],
    )
  const list = some(reached, jobs.length, idOf, 'work order').map(
    (place, i): WorkOrder => ({
      id: 'W-' + (1041 + 7 * i),
      place,
      what: jobs[i][0],
      priority: jobs[i][1],
      takes: 10 + 5 * Math.floor(chance('takes', idOf(place)) * 7),
    }),
  )
  const what = extra[story.id]
  return what && story.place
    ? [{ id: 'W-1099', place: story.place, what, priority: 'urgent', takes: 45 }, ...list]
    : list
}

// Cameras

export interface Sight {
  from: XY
  to: XY
}
const LEAST = 7
/** The longest straight stretch near the start of a walk, on its first floor. */
export function sightOf(points: readonly (readonly number[])[]): Sight | undefined {
  let best: Sight | undefined
  let walked = 0
  for (let i = 0; i < points.length - 1 && walked < 90; ) {
    const from = points[i]
    let j = i + 1
    const way = (k: number) => Math.atan2(points[k][1] - points[k - 1][1], points[k][0] - points[k - 1][0])
    while (j + 1 < points.length && Math.abs(Math.sin(way(j + 1) - way(i + 1))) < 0.06) j++
    const to = points[j]
    const long = Math.hypot(to[0] - from[0], to[1] - from[1])
    if (long >= LEAST && (!best || long > away(best.from, best.to)))
      best = { from: [from[0], from[1]], to: [to[0], to[1]] }
    walked += long
    i = j
  }
  return best
}
const cameras = new WeakMap<object, Map<Storey, { key: string; sight: Sight }[]>>()
/** Places for cameras: hallways by the doors and lifts of a floor, none two in the same spot. */
export function camerasOf(stats: CampusStats, storey: Storey) {
  let known = cameras.get(stats)
  if (!known) cameras.set(stats, (known = new Map()))
  const last = known.get(storey)
  if (last) return last
  const here = [...stats.targets('exit'), ...stats.targets('lift'), ...stats.targets('washroom'), ...stats.rooms]
    .filter((p) => p.storey === storey)
    .slice(0, 60)
  const found: { key: string; sight: Sight; at: XY }[] = []
  for (const place of spread(here, 12)) {
    if (found.length >= (storey === 'B' ? 2 : 6)) break
    const line = stats.nearest(place, 'exit', 'walk', 1)?.[0]?.line[0]
    const sight = line?.storey === storey ? sightOf(line.points) : undefined
    if (sight && found.every(({ at }) => away(at, sight.from) > 10))
      found.push({ key: idOf(place), sight, at: sight.from })
  }
  known.set(storey, found)
  return found
}

/** The camera that a scenario is in front of: the closest on the floor of its place. */
export function witness(list: readonly Device[], { place }: Story): Device | undefined {
  if (!place) return undefined
  return list
    .filter(({ kind, storey, online }) => kind === 'camera' && storey === place.storey && online)
    .sort((a, b) => away(a.at, place.at) - away(b.at, place.at))[0]
}

// Safety equipment

export type KitKind = 'extinguisher' | 'standpipe'
export interface Kit extends StatPoint {
  id: string
  kind: KitKind
}
const REACH: Record<KitKind, number> = { extinguisher: 22, standpipe: 30 }
/**
 * Extinguishers about as far apart as a code asks, and a standpipe by each set of stairs. Our map records neither, so
 * these are not where the real ones are.
 */
export function kitOf(stats: Pick<CampusStats, 'rooms' | 'targets'>, storey: Storey): Kit[] {
  const here = (list: readonly StatPlace[]) => list.filter((p) => p.storey === storey)
  const apart = (kind: KitKind, places: readonly StatPlace[]) => {
    const taken: StatPlace[] = []
    for (const place of places) if (taken.every((t) => away(t.at, place.at) > REACH[kind])) taken.push(place)
    return taken.map(({ at }, i): Kit => ({ id: `${kind}/${storey}/${i}`, kind, storey, at }))
  }
  const [exits, lifts, stairs] = (['exit', 'lift', 'stairs'] as const).map((kind) => here(stats.targets(kind)))
  return [
    ...apart('extinguisher', [...exits, ...lifts, ...here(stats.rooms)]),
    ...apart('standpipe', stairs.length ? stairs : lifts),
  ]
}
/** Which way a camera looks, in degrees clockwise from up the plan. */
export const facingOf = ({ from, to }: Sight) => (Math.atan2(to[0] - from[0], from[1] - to[1]) * 180) / Math.PI

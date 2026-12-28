/**
 * What people have told us about the campus that the packaged walking network does not know: links it lacks
 * (`link-edits.json`), when doors lock (`door-hours.json`), areas that are blocked off (`closed-areas.json`) and
 * lifts and stairs that are out of service (`out-of-service.json`).
 * Each file has a reader that keeps every good item and says what is wrong with the others, one message an item,
 * so an editor can show them beside what was typed. Everything here is about the files alone. No DOM.
 */
import { insideMetres, type XZ } from './areaShape.ts'
import {
  campusTime,
  dayText,
  isOpen,
  nextChange,
  parseDate,
  parseHours,
  readCampusTime,
  type Hours,
} from './openHours.ts'

export type CampusFloor = 'B' | '1' | '2' | '3' | '4'
const floors: readonly unknown[] = ['B', '1', '2', '3', '4']
/** Floors drawn on their own plans. Areas on them are shown, and a trip across one is refused. */
const facilityFloors: readonly unknown[] = ['11-1', '11-2', '14-1', '14-2', '14-3']

/** A way through that the packaged network lacks. Both ends are points of that network, within 5 cm. */
export interface AddedLink {
  id: string
  /** As it follows "is" or "through": "the door by 03-3030". */
  name: string
  floor: CampusFloor
  from: XZ
  to: XZ
  note?: string
  source?: string
  checked?: string
}
/** One of: an outdoor entrance or a room by its number, an added link, or a door of the packaged network. */
export type DoorPlace = { entrance: string } | { room: string } | { link: string } | { door: number }
export interface DoorRule {
  id: string
  /** As it follows "is" or "through": "the door by 03-3030". */
  name: string
  at: DoorPlace
  /** When anybody can walk through. */
  hours?: Hours
  /**
   * What it is outside those hours, or always when it has none: locked for everybody (as when this is left out),
   * open with a fob, or an emergency exit, which directions never use at any hour.
   */
  access?: 'locked' | 'fob' | 'emergency'
  /** Shut for a while, whatever its hours. Directions never use it then. Its first and last days count. */
  closed?: Closure
  note?: string
  /** Where all this comes from, and the day it was checked. `hours` may say so for itself. */
  source?: string
  checked?: string
}
export interface Closure {
  reason?: string
  /** Campus dates, or dates with times. A last date counts to the end of that day. */
  from?: string
  to?: string
}
/** A fence round an area outdoors, which the campus model builds (`fencePieces.ts`). */
export interface AreaFence {
  kind: FenceKind
  /** Metres to the top. */
  height: number
  /** Each by the place at its middle, longitude and latitude, and its metres across. It stays on the closest side. */
  gates?: { at: XZ; width: number }[]
  /** It does not go all the way round: nothing stands between the area's last corner and its first. */
  open?: true
}
export const fenceKinds = { mesh: 'Wire mesh', rails: 'Rails', boards: 'Wooden boards' } as const
export type FenceKind = keyof typeof fenceKinds
/** What one that was just drawn starts with. */
export const newFence: AreaFence = { kind: 'mesh', height: 2 }
export const FENCE_HEIGHT = { min: 0.5, max: 5 }
export const GATE_WIDTH = { min: 0.8, max: 15 }
export interface ClosedArea {
  id: string
  name: string
  floor: CampusFloor | '11-1' | '11-2' | '14-1' | '14-2' | '14-3' | 'outdoors'
  /** The drawing's metres, x and z, indoors. Longitude and latitude outdoors. The first point is not repeated. */
  ring: XZ[]
  /**
   * Nobody can cross a closed one. Directions go round one to avoid where a way round is not much longer.
   * An open one is only fenced: people walk in through its gates.
   */
  mode: 'closed' | 'avoid' | 'open'
  /** Outdoors. The fence stands there in place of the red or amber of other areas. */
  fence?: AreaFence
  reason?: string
  /** Campus dates, or dates with times. A last date counts to the end of that day. */
  from?: string
  to?: string
  /** Within those dates, when it applies. Always, when left out. */
  hours?: Hours
  note?: string
}
/** A lift, stairs or a ramp that nobody can use for now. */
export interface OutOfService extends Closure {
  id: string
  /** As it follows "is": "lift 04". */
  name: string
  /** A lift by its name in the drawings, or stairs by their number in the walking network (`climbs.ts`). */
  at: { lift: string } | { stairs: string }
  note?: string
  source?: string
  checked?: string
}
export interface CampusRules {
  links: AddedLink[]
  doors: DoorRule[]
  areas: ClosedArea[]
  outages?: OutOfService[]
}
export const noRules: CampusRules = { links: [], doors: [], areas: [] }

/** `item` is its position in the file's list, and -1 is the file itself. */
export type Problem = { item: number; id?: string; message: string }
export type Checked<T> = { items: T[]; problems: Problem[] }

const record = (value: unknown): value is Record<string, unknown> =>
  !!value && typeof value === 'object' && !Array.isArray(value)
function check(ok: unknown, message: string): asserts ok {
  if (!ok) throw Error(message)
}
function checkList<T extends { id: string }>(
  file: unknown,
  list: string,
  read: (item: Record<string, unknown>) => T,
): Checked<T> {
  const refused = (message: string) => ({ items: [], problems: [{ item: -1, message }] })
  if (!record(file)) return refused('The file must be an object.')
  if (file.version !== 1) return refused('The file must say "version": 1.')
  const rows = file[list]
  if (!Array.isArray(rows)) return refused(`The file must have a list called "${list}".`)
  const items: T[] = []
  const problems: Problem[] = []
  const seen = new Set<string>()
  rows.forEach((row: unknown, item) => {
    try {
      check(record(row), 'It must be an object.')
      const next = read(row)
      check(!seen.has(next.id), `Another item is also called "${next.id}".`)
      seen.add(next.id)
      items.push(next)
    } catch (error) {
      const id = record(row) && typeof row.id === 'string' ? row.id : undefined
      problems.push({ item, ...(id && { id }), message: error instanceof Error ? error.message : 'It cannot be read.' })
    }
  })
  return { items, problems }
}
function only(row: Record<string, unknown>, keys: readonly string[]) {
  const other = Object.keys(row).find((key) => !keys.includes(key))
  check(other === undefined, `"${other}" is not something it can have.`)
}
function text(row: Record<string, unknown>, key: string): string | undefined {
  const value = row[key]
  if (value === undefined) return undefined
  check(typeof value === 'string' && value.trim(), `The ${key} must be words.`)
  return value.trim()
}
function identity(row: Record<string, unknown>) {
  check(typeof row.id === 'string' && /^[\w-]{1,64}$/.test(row.id), 'It needs an id of letters, numbers and dashes.')
  const name = text(row, 'name')
  check(name, 'It needs a name.')
  return { id: row.id, name }
}
function point(value: unknown, what: string): XZ {
  check(
    Array.isArray(value) && value.length === 2 && value.every((n) => typeof n === 'number' && Number.isFinite(n)),
    what + ' must be a point of two numbers.',
  )
  return [value[0], value[1]]
}
const given = <T extends object>(values: T) =>
  Object.fromEntries(Object.entries(values).filter(([, value]) => value !== undefined)) as {
    [K in keyof T]: Exclude<T[K], undefined>
  }

export const checkLinks = (file: unknown): Checked<AddedLink> =>
  checkList(file, 'links', (row) => {
    only(row, ['id', 'name', 'floor', 'from', 'to', 'note', 'source', 'checked'])
    const { id, name } = identity(row)
    check(floors.includes(row.floor), 'The floor must be B, 1, 2, 3 or 4.')
    const [from, to] = [point(row.from, 'The start'), point(row.to, 'The end')]
    const metres = Math.hypot(to[0] - from[0], to[1] - from[1])
    check(metres > 0.05, 'Its two ends are at the same place.')
    check(metres <= 50, 'It is longer than 50 m. Join it up from shorter links.')
    return {
      id,
      name,
      floor: row.floor as CampusFloor,
      from,
      to,
      ...given({
        note: text(row, 'note'),
        source: text(row, 'source'),
        checked: row.checked === undefined ? undefined : parseDate(row.checked, 'The day checked'),
      }),
    }
  })

const sourced = (row: Record<string, unknown>) => ({
  source: text(row, 'source'),
  checked: row.checked === undefined ? undefined : parseDate(row.checked, 'The day checked'),
})
/** The two ends of a time, each a date or a date with a time. */
function span(row: Record<string, unknown>) {
  const time = (key: 'from' | 'to') => {
    const value = row[key]
    if (value === undefined) return undefined
    if (typeof value === 'string' && value.includes('T')) {
      check(readCampusTime(value), `The ${key} time must be like 2027-01-31T08:00.`)
      return value
    }
    return parseDate(value, key === 'from' ? 'The first day' : 'The last day')
  }
  const [from, to] = [time('from'), time('to')]
  check(!from || !to || moment(from, false) < moment(to, true), 'It ends before it starts.')
  return { from, to }
}
function closure(value: unknown): Closure {
  check(record(value), 'What it is closed for must be an object.')
  only(value, ['reason', 'from', 'to'])
  return given({ reason: text(value, 'reason'), ...span(value) })
}

/** `links` are those of `link-edits.json`, to find a rule left behind by one taken out. */
export const checkDoors = (file: unknown, links?: readonly Pick<AddedLink, 'id'>[]): Checked<DoorRule> =>
  checkList(file, 'doors', (row) => {
    only(row, ['id', 'name', 'at', 'hours', 'access', 'closed', 'note', 'source', 'checked'])
    const { id, name } = identity(row)
    check(record(row.at) && Object.keys(row.at).length === 1, 'Say which door: an entrance, a room, a link or a door.')
    const [kind, which] = Object.entries(row.at)[0]
    if (kind === 'door') check(Number.isInteger(which) && Number(which) > 0, 'The door must be its number.')
    else {
      check(['entrance', 'room', 'link'].includes(kind), 'Say which door: an entrance, a room, a link or a door.')
      check(typeof which === 'string' && which.trim(), `The ${kind} must be its number or id.`)
      check(kind !== 'link' || !links || links.some((l) => l.id === which), `There is no link called "${which}".`)
    }
    const { access } = row
    check(
      access === undefined || access === 'locked' || access === 'fob' || access === 'emergency',
      'The access must be "locked", "fob" or "emergency".',
    )
    const hours = row.hours === undefined ? undefined : parseHours(row.hours)
    const closed = row.closed === undefined ? undefined : closure(row.closed)
    check(hours || access || closed, 'It needs hours, or an access of "locked", "fob" or "emergency".')
    check(access !== 'emergency' || !hours, 'An emergency exit has no hours.')
    return {
      id,
      name,
      at: row.at as DoorPlace,
      ...given({ hours, access, closed, note: text(row, 'note'), ...sourced(row) }),
    }
  })

/** The first moment of a campus date or time, or the first moment after it. */
function moment(value: string, end: boolean): Date {
  if (value.includes('T')) return readCampusTime(value)!
  return campusTime(Date.parse(value + 'T00:00:00Z') / 86_400_000 + Number(end), 0)
}
function fenceOf(value: unknown): AreaFence {
  check(record(value), 'The fence must be an object.')
  only(value, ['kind', 'height', 'gates', 'open'])
  const { kind, height, gates, open } = value
  check(
    typeof kind === 'string' && Object.keys(fenceKinds).includes(kind),
    'The fence must be "mesh", "rails" or "boards".',
  )
  const within = (n: unknown, { min, max }: { min: number; max: number }): n is number =>
    typeof n === 'number' && n >= min && n <= max
  check(within(height, FENCE_HEIGHT), 'A fence is 0.5 to 5 metres high.')
  check(gates === undefined || Array.isArray(gates), 'The gates must be a list.')
  check(open === undefined || open === true, 'A fence is "open": true, or leaves it out.')
  return {
    kind: kind as FenceKind,
    height,
    ...(gates?.length && {
      gates: gates.map((gate: unknown) => {
        check(record(gate), 'A gate must be an object.')
        only(gate, ['at', 'width'])
        check(within(gate.width, GATE_WIDTH), 'A gate is 0.8 to 15 metres wide.')
        return { at: point(gate.at, 'The middle of a gate'), width: gate.width }
      }),
    }),
    ...(open && { open }),
  }
}
export const checkAreas = (file: unknown): Checked<ClosedArea> =>
  checkList(file, 'areas', (row) => {
    only(row, ['id', 'name', 'floor', 'ring', 'mode', 'reason', 'from', 'to', 'hours', 'note', 'fence'])
    const { id, name } = identity(row)
    const { floor, mode } = row
    check(
      floors.includes(floor) || facilityFloors.includes(floor) || floor === 'outdoors',
      'The floor must be B, 1, 2, 3, 4 or "outdoors".',
    )
    const fence = row.fence === undefined ? undefined : fenceOf(row.fence)
    check(!fence || floor === 'outdoors', 'Only an area outdoors can have a fence.')
    check(
      mode === 'closed' || mode === 'avoid' || (mode === 'open' && fence),
      'The mode must be "closed" or "avoid", or "open" with a fence.',
    )
    check(Array.isArray(row.ring), 'It needs a ring of points.')
    const ring = row.ring.map((p: unknown) => point(p, 'Each corner'))
    const last = ring.at(-1)
    if (ring.length > 1 && last && last[0] === ring[0][0] && last[1] === ring[0][1]) ring.pop()
    check(ring.length >= 3, 'It needs three corners or more.')
    const lonLat = ring.every(([x, y]) => x > -123 && x < -122.6 && y > 53.8 && y < 54)
    check(
      floor === 'outdoors' ? lonLat : ring.every((p) => p.every((n) => Math.abs(n) < 1000)),
      floor === 'outdoors' ? 'Its corners must be longitude and latitude on campus.' : 'Its corners must be in metres.',
    )
    check(!crossesItself(ring), 'Its sides cross each other.')
    const { from, to } = span(row)
    const hours = row.hours === undefined ? undefined : parseHours(row.hours)
    return {
      id,
      name,
      floor: floor as ClosedArea['floor'],
      ring,
      mode,
      ...given({ reason: text(row, 'reason'), from, to, hours, note: text(row, 'note'), fence }),
    }
  })
export function crossesItself(ring: readonly XZ[]) {
  const turn = (a: XZ, b: XZ, c: XZ) => Math.sign((b[0] - a[0]) * (c[1] - a[1]) - (b[1] - a[1]) * (c[0] - a[0]))
  return ring.some((a, i) => {
    const b = ring[(i + 1) % ring.length]
    return ring.some((c, j) => {
      if (j <= i + 1 || (i === 0 && j === ring.length - 1)) return false
      const d = ring[(j + 1) % ring.length]
      return turn(a, b, c) * turn(a, b, d) < 0 && turn(c, d, a) * turn(c, d, b) < 0
    })
  })
}

export const checkOutages = (file: unknown): Checked<OutOfService> =>
  checkList(file, 'outages', (row) => {
    only(row, ['id', 'name', 'at', 'reason', 'from', 'to', 'note', 'source', 'checked'])
    const { id, name } = identity(row)
    const [[kind, which] = []] = record(row.at) ? Object.entries(row.at) : []
    check(
      record(row.at) && Object.keys(row.at).length === 1 && (kind === 'lift' || kind === 'stairs'),
      'Say which lift or stairs.',
    )
    check(typeof which === 'string' && which.trim(), `The ${kind} must be its name or number.`)
    return {
      id,
      name,
      at: row.at as OutOfService['at'],
      ...given({ reason: text(row, 'reason'), ...span(row), note: text(row, 'note'), ...sourced(row) }),
    }
  })

/** Every file at once. Items with a problem are left out of the rules. */
export function checkRules(files: { links?: unknown; doors?: unknown; areas?: unknown; outages?: unknown }) {
  const empty = <K extends string>(list: K) => ({ version: 1, [list]: [] })
  const links = checkLinks(files.links ?? empty('links'))
  const doors = checkDoors(files.doors ?? empty('doors'), links.items)
  const areas = checkAreas(files.areas ?? empty('areas'))
  const outages = checkOutages(files.outages ?? empty('outages'))
  return {
    rules: {
      links: links.items,
      doors: doors.items,
      areas: areas.items,
      outages: outages.items,
    } satisfies CampusRules,
    problems: { links: links.problems, doors: doors.problems, areas: areas.problems, outages: outages.problems },
  }
}

export type DoorState =
  | { open: true; until?: Date }
  | { open: false; why: 'locked' | 'fob' | 'emergency' | 'closed'; until?: Date }
export function doorState(
  { hours, access, closed }: Pick<DoorRule, 'hours' | 'access' | 'closed'>,
  at: Date,
): DoorState {
  if (closed) {
    const shut = areaState(closed, at)
    if (shut.on) return { open: false, why: 'closed', until: shut.until }
    const usual: DoorState = hours || access ? doorState({ hours, access }, at) : { open: true }
    const starts = closed.from === undefined ? undefined : moment(closed.from, false)
    if (!usual.open || !starts || starts <= at || (usual.until && usual.until <= starts)) return usual
    return { open: true, until: starts }
  }
  if (access === 'emergency') return { open: false, why: 'emergency' }
  const why = access ?? 'locked'
  if (!hours) return { open: false, why }
  const until = nextChange(hours, at)
  return isOpen(hours, at) ? { open: true, until } : { open: false, why, until }
}

/** Whether an area is blocked off then, and until when if that is known. */
export function areaState({ from, to, hours }: Pick<ClosedArea, 'from' | 'to' | 'hours'>, at: Date) {
  const end = to === undefined ? undefined : moment(to, true)
  if ((from !== undefined && at < moment(from, false)) || (end && at >= end)) return { on: false } as const
  if (hours && !isOpen(hours, at)) return { on: false } as const
  const change = hours && nextChange(hours, at)
  const until = end && change ? (end < change ? end : change) : (end ?? change)
  return { on: true, until } as const
}
/** A lift or stairs, or a door closed for a while, has the dates of an area and no hours. */
export const outagesAt = ({ outages = [] }: CampusRules, at: Date) => outages.filter((o) => areaState(o, at).on)
/** The areas that stop or turn people away then. One that is only fenced does neither. */
export const areasAt = (rules: CampusRules, at: Date) =>
  rules.areas.filter((area) => area.mode !== 'open' && areaState(area, at).on)

/** "Until 5 January", "From 2 to 5 January at 8:00" and the like, for people looking at one. */
export function areaDates({ from, to }: Pick<ClosedArea, 'from' | 'to'>): string | undefined {
  const [a, b] = [from, to].map((value) => value && dayText(value))
  if (a && b) return a === b ? a : `${a} to ${b}`
  return a ? 'From ' + a : b ? 'Until ' + b : undefined
}

/** How much of a line is inside, in the line's own units. Nothing where it stays out. */
export const crosses = (points: readonly (readonly number[])[], area: Pick<ClosedArea, 'ring'>) =>
  insideMetres(points, area.ring) > 0

/** Whether the time a trip is walked at can change it. */
export const timedRules = ({ doors, areas, outages = [] }: CampusRules) =>
  doors.some((door) => door.hours ?? door.closed?.from ?? door.closed?.to) ||
  outages.some((outage) => outage.from ?? outage.to) ||
  areas.some((area) => area.hours ?? area.from ?? area.to)

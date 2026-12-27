/**
 * Who is where: UNBC's published offices, services, student groups and people joined to the map's
 * rooms. `scripts/indoor-maps/directory/refresh.mjs` writes the file. Names stay in search and the
 * panel. On the map's labels, only a group whose rooms are one place is named. No DOM.
 */
import type { DirectoryIcon, DirectoryLink, DirectoryShow } from '../../../scripts/indoor-maps/directory/build.mjs'
import type { CampusMapData, Destination } from './campusJourney'
import { facilityPlace, isFacility } from './facilityRoutes'
import { hallPlace } from './hallSpots'
import type { ModelRoom } from './modelNumbers'
import type { Hours } from './openHours'
import type { RoomLabel } from './roomLabels'

export const groupKinds = {
  student: 'Student organizations',
  service: 'Student and campus services',
  food: 'Food and drink',
  library: 'Library and archives',
  research: 'Research centres and labs',
  administration: 'Administration',
  academic: 'Faculties, schools and programs',
} as const
export type GroupKind = keyof typeof groupKinds

export type OfficeGroup = {
  id: string
  name: string
  kind: GroupKind
  url: string
  /** Its abbreviation, or the name people use for it. Shown before the full name, and found by a search. */
  short?: string
  aka?: string[]
  parent?: string
  logo?: string
  /** Stands for it on the map where it has no logo. */
  icon?: DirectoryIcon
  /** What stands for it on the map, where that is more than its rooms' own labels. */
  show?: DirectoryShow
  /** Pages besides its website, such as a booking form or a menu. */
  links?: DirectoryLink[]
  hours?: Hours
  /** Its public desk. Nobody's own number. */
  phone?: string
  note?: string
  /** Where it is when no room is known. */
  place?: string
  /**
   * The main room first. `source` is the page that gives the room, "drawing" for the label on the floor
   * drawing, or "reported". `enter` is the listed room to walk to when this one is reached through it.
   */
  rooms?: { room: string; what?: string; source: string; enter?: string }[]
  /** Its rooms on a floor are one place. Choosing any of them shows them all, each still with its own number. */
  together?: boolean
  /** With `together`, the room that stands for the others on its floor. Finding any of them leads to it. */
  front?: string
}
export type OfficePerson = {
  slug: string
  name: string
  titles: string[]
  rooms: string[]
  groups: string[]
  /** An office the map does not have, such as one at another campus. */
  office?: string
  campus?: string
}
export type OfficePacket = {
  format: 'campus-directory'
  version: 1
  retrieved: string
  groups: OfficeGroup[]
  people: OfficePerson[]
  /** Which group comes first in a room that several share, by room. Any left out follow in the file's order. */
  order?: Record<string, string[]>
  /** Rooms that are walked to through another, such as a reception: that room, then the ones inside. */
  entrances?: Record<string, string[]>
}
export type OfficeEntry = { group: OfficeGroup; person?: undefined } | { person: OfficePerson; group?: undefined }
/** An entry as a link names it. */
export type OfficeRef = { group: string } | { person: string }
export type OfficePlace = Destination | ModelRoom
/** A place directions can lead to. The map's other rooms have a location only. */
export type WalkPlace = Exclude<OfficePlace, { number: string }>
type OfficeCampus = Pick<CampusMapData, 'network'> & {
  directory: Pick<CampusMapData['directory'], 'pick'>
  floors: CampusMapData['floors']
  modelRooms: ModelRoom[]
}

export const profileUrl = (person: OfficePerson) => 'https://www.unbc.ca/people/' + person.slug
export const officeName = (entry: OfficeEntry) => (entry.group ?? entry.person).name
export const officeRef = (entry: OfficeEntry): OfficeRef =>
  entry.group ? { group: entry.group.id } : { person: entry.person.slug }
export const officeKey = (entry: OfficeEntry) => (entry.group ? entry.group.id : 'person/' + entry.person.slug)

/** What stands for a group on the map besides its rooms' own labels: what it asks for, or an icon given it for want of a logo. */
export const markerOf = ({
  show,
  icon,
  logo,
}: Pick<OfficeGroup, 'show' | 'icon' | 'logo'>): DirectoryShow | undefined =>
  show ?? (icon && !logo ? 'icon' : undefined)

/** What an organization's entry can be without. */
export const missingParts = {
  room: 'No room',
  logo: 'No logo',
  website: 'No website of its own',
  hours: 'No hours',
} as const
export type MissingPart = keyof typeof missingParts
/** Whether an entry lacks a part. A page several entries give is not one's own. */
export function lacks(group: OfficeGroup, part: MissingPart, all: readonly OfficeGroup[]) {
  if (part === 'room') return !group.rooms?.length
  if (part !== 'website') return !group[part]
  return !group.url || all.some((other) => other.id !== group.id && other.url === group.url)
}

/** The number a room is known by, whichever list it comes from. */
export const placeNumber = (place: OfficePlace) =>
  'number' in place ? place.number : 'key' in place ? place.name : place.id
const floorOf = (place: OfficePlace): string | undefined =>
  'floor' in place ? place.floor : isFacility(place) ? place.level : undefined
export const placeKey = (place: OfficePlace) => ('floor' in place ? place.floor : '') + '/' + placeNumber(place)

/** The address of a place: its card, or a start there, as a "You are here" sign has it. */
export function placeParams(place: OfficePlace, start = false) {
  return new URLSearchParams({
    // By its number, which outlasts the drawing's own ids: a printed code cannot be corrected.
    [start && !('number' in place) ? 'from' : 'room']: placeNumber(place),
    // A number may be on two floors.
    ...('floor' in place && { floor: place.floor }),
  })
}

/** A published room on the map. A bay such as 09-272B that is not drawn is shown at its room, 09-272. */
export function officePlace(campus: OfficeCampus, number: string): OfficePlace | undefined {
  for (const floor of campus.floors) {
    const place = campus.directory.pick(number, floor)
    if (place) return place
  }
  const place =
    campus.modelRooms.find((room) => room.number === number || room.alias === number) ??
    facilityPlace(campus.network, number)
  return place ?? (/\d[A-Z]$/.test(number) ? officePlace(campus, number.slice(0, -1)) : undefined)
}

/** Words that appear in a question about a place without saying which. */
const filler = new Set(['a', 'at', 'for', 'in', 'is', 'of', 'office', 'offices', 'room', 'the', 'unbc', 'where'])
const words = (text: string) =>
  text
    .normalize('NFD')
    .replace(/[\u0300-\u036f’']/g, '')
    .toLowerCase()
    .replace(/\bcenter/g, 'centre')
    .split(/[^a-z0-9]+/)
    .filter(Boolean)
// "Cashiers" finds Cashier and "society" finds societies.
const stem = (word: string) => (word.length > 3 ? word.replace(/(?:ies|y|s)$/, '') : word)

type Indexed = { entry: OfficeEntry; name: string[]; short: string[]; more: string[]; rooms: string[] }

/** 0 is best. Every word typed has to begin a word of the entry. */
function rank({ name, short, more, rooms }: Indexed, asked: string[], number: string): number | undefined {
  if (number) return rooms.some((room) => room.startsWith(number)) ? 0 : undefined
  const begins = (list: string[]) => asked.every((word) => list.some((w) => w.startsWith(word)))
  const label = asked.join(' ')
  if (short.includes(label) || name.join(' ') === label) return 0
  if (begins(name)) return name[0].startsWith(asked[0]) ? 1 : 2
  return begins([...name, ...short.flatMap((s) => s.split(' '))]) ? 3 : begins([...name, ...more]) ? 4 : undefined
}

export function officeDirectory(packet: OfficePacket, campus: OfficeCampus) {
  if (packet.format !== 'campus-directory' || packet.version !== 1)
    throw Error('The campus directory is in a newer format.')
  const groups = new Map(packet.groups.map((group) => [group.id, group]))
  const people = new Map(packet.people.map((person) => [person.slug, person]))
  const members = new Map<string, OfficePerson[]>()
  for (const person of packet.people)
    for (const id of person.groups) members.set(id, [...(members.get(id) ?? []), person])
  const entries: OfficeEntry[] = [
    ...packet.groups.map((group) => ({ group })),
    ...packet.people.map((person) => ({ person })),
  ]
  const roomsOf = (entry: OfficeEntry) => entry.group?.rooms?.map((r) => r.room) ?? entry.person?.rooms ?? []
  const index = entries.map((entry): Indexed => {
    const { group, person } = entry
    const stems = (text: string) =>
      words(text)
        .filter((word) => !filler.has(word))
        .map(stem)
    return {
      entry,
      name: stems(officeName(entry)),
      short: [group?.short, ...(group?.aka ?? [])].flatMap((text) => (text ? [stems(text).join(' ')] : [])),
      more: stems(
        group
          ? [
              groupKinds[group.kind],
              groups.get(group.parent ?? '')?.short,
              ...(groups.get(group.parent ?? '')?.aka ?? []),
              ...(group.rooms ?? []).map((r) => r.what),
            ].join(' ')
          : [...person.titles, ...person.groups.map((id) => groups.get(id)?.name)].join(' '),
      ),
      rooms: roomsOf(entry),
    }
  })
  const places = new Map<string, OfficePlace | undefined>()
  function placeOf(number: string) {
    if (!places.has(number)) places.set(number, officePlace(campus, number))
    return places.get(number)
  }
  const occupied = new Map<string, OfficeEntry[]>()
  for (const entry of entries)
    for (const place of new Set(roomsOf(entry).map(placeOf)))
      if (place) occupied.set(placeKey(place), [...(occupied.get(placeKey(place)) ?? []), entry])
  for (const [room, first] of Object.entries(packet.order ?? {})) {
    const place = placeOf(room)
    const turn = ({ group }: OfficeEntry) => {
      const at = group ? first.indexOf(group.id) : -1
      return at < 0 ? first.length : at
    }
    if (place) occupied.get(placeKey(place))?.sort((a, b) => turn(a) - turn(b))
  }
  const at = (place: OfficePlace) => occupied.get(placeKey(place)) ?? []
  /** A group's rooms on the map, its front room first where it has one. */
  function placesOf(entry: OfficeEntry) {
    const { group } = entry
    const front = group?.together ? group.front : undefined
    return [...roomsOf(entry)]
      .sort((a, b) => Number(b === front) - Number(a === front))
      .flatMap((number) => placeOf(number) ?? [])
  }
  function combined(place: OfficePlace): { group: OfficeGroup; rooms: OfficePlace[] } | undefined {
    const group = at(place).find((entry) => entry.group?.together)?.group
    if (!group) return undefined
    const near = placesOf({ group }).filter((room) => floorOf(room) === floorOf(place))
    return near.length > 1 ? { group, rooms: near } : undefined
  }
  /** The room that stands for this one: the front room of the place it is part of, or itself. */
  function frontOf(place: OfficePlace): OfficePlace {
    const one = combined(place)
    const front = one?.group.front && placeOf(one.group.front)
    return front && floorOf(front) === floorOf(place) ? front : place
  }
  const inward = new Map<string, string>()
  const lead = (room: string, enter: string) => {
    const place = placeOf(room)
    if (place) inward.set(placeKey(place), enter)
  }
  for (const [enter, rooms] of Object.entries(packet.entrances ?? {})) for (const room of rooms) lead(room, enter)
  for (const { rooms } of packet.groups) for (const { room, enter } of rooms ?? []) if (enter) lead(room, enter)
  /**
   * Where directions go for a room the map has only a location for: the room it is entered through, or the hallway
   * in front of it, if known.
   */
  function wayIn(place: OfficePlace): WalkPlace | undefined {
    if (!('number' in place)) return undefined
    const front = frontOf(place)
    const enter = inward.get(placeKey(place))
    const way = 'number' in front ? enter && placeOf(enter) : front
    return way && !('number' in way) ? way : hallPlace(place.number)
  }

  /** An entry's rooms by floor, its main room's floor first. The map shows one floor at a time. */
  function floorsOf(entry: OfficeEntry): OfficePlace[][] {
    const floors = new Map<string | undefined, OfficePlace[]>()
    for (const place of new Set(placesOf(entry)))
      floors.set(floorOf(place), [...(floors.get(floorOf(place)) ?? []), place])
    return [...floors.values()]
  }

  return {
    retrieved: packet.retrieved,
    size: { groups: packet.groups.length, people: packet.people.length },
    groups: packet.groups as readonly OfficeGroup[],
    placeOf,
    group: (id: string) => groups.get(id),
    find: (ref: OfficeRef): OfficeEntry | undefined => {
      const group = 'group' in ref ? groups.get(ref.group) : undefined
      const person = 'person' in ref ? people.get(ref.person) : undefined
      return group ? { group } : person && { person }
    },
    ofKind: (kind: GroupKind) =>
      packet.groups.filter((group) => group.kind === kind).sort((a, b) => a.name.localeCompare(b.name)),
    partsOf: (id: string) => packet.groups.filter((group) => group.parent === id),
    peopleIn: (id: string) => members.get(id) ?? [],
    /** Everyone and everything published at a room. */
    at,
    /** The same, with those of the rooms a front room stands for. */
    here: (place: OfficePlace) =>
      frontOf(place) === place && combined(place)?.group.front
        ? [...new Set([place, ...combined(place)!.rooms].flatMap(at))]
        : at(place),
    /** Where to show an entry: its front room, or its first. */
    mainOf: (entry: OfficeEntry): OfficePlace | undefined => placesOf(entry)[0],
    /** The group whose rooms are one place here, with those on this floor, the front or main one first. */
    combined,
    frontOf,
    wayIn,
    floorsOf,
    /**
     * The map's labels for groups whose rooms are one place: the name once a floor, at the front or main room.
     * A group with a marker has it at its main room, and once a floor where its rooms are one place.
     */
    mapLabels(): ReadonlyMap<string, RoomLabel> {
      const labels = new Map<string, RoomLabel>()
      for (const group of packet.groups.filter((g) => g.together)) {
        const rooms = placesOf({ group })
        for (const floor of new Set(rooms.map(floorOf))) {
          const [main, ...others] = rooms.filter((room) => floorOf(room) === floor).map(placeNumber)
          if (!others.length) continue
          labels.set(main, { rank: 'room', text: group.name + '\n' + [main, ...others].join(', ') })
          for (const number of others) labels.set(number, { rank: 'never', text: number })
        }
      }
      for (const group of packet.groups) {
        const show = markerOf(group)
        const mark = show === 'name' ? undefined : show && show + '/' + group[show]
        for (const [place] of show ? floorsOf({ group }).slice(0, group.together ? undefined : 1) : []) {
          const number = placeNumber(place)
          const name = labels.get(number) ?? { rank: 'room', text: (group.short ?? group.name) + '\n' + number }
          labels.set(number, { ...name, ...(mark && { mark }) })
        }
      }
      return labels
    },
    search(query: string, limit = { groups: 5, people: 6 }): OfficeEntry[] {
      const number = /^\s*\d{1,2}\s*-/.test(query) ? query.toUpperCase().replace(/\s/g, '').replace(/^\d-/, '0$&') : ''
      const asked = words(query)
        .filter((word) => !filler.has(word))
        .map(stem)
      if (!number && asked.join('').length < 2) return []
      const found = index
        .flatMap((row) => {
          const score = rank(row, asked, number)
          return score === undefined ? [] : [{ entry: row.entry, score }]
        })
        .sort((a, b) => a.score - b.score || officeName(a.entry).localeCompare(officeName(b.entry)))
        .map(({ entry }) => entry)
      return [
        ...found.filter((e) => e.group).slice(0, limit.groups),
        ...found.filter((e) => e.person).slice(0, limit.people),
      ]
    },
  }
}
export type Offices = ReturnType<typeof officeDirectory>

/**
 * The campus as one list of places for another screen, such as a kiosk: offices and services, marks and rooms,
 * each with the key that directions know it by. `scripts/indoor-maps/pack-venue.mjs` writes it into the venue
 * package, so nothing here is worked out again by whoever shows it. People are left out. No DOM.
 */
import type { CampusMapData, Destination } from '../campusJourney'
import { indoors } from '../campusJourney'
import { markKinds, onFloor, type CampusMark, type MarkKind } from '../campusMarks'
import type { CampusStats } from '../campusStatsTypes'
import { campusClimbs, climbKey, type Climb } from '../climbs'
import { destinations, isFacility } from '../facilityRoutes'
import { hallSpots } from '../hallSpots'
import type { Storey } from '../mapFloors'
import { markEnd } from '../markEnds'
import type { ModelRoom } from '../modelNumbers'
import {
  groupKinds,
  officeDirectory,
  placeNumber,
  type GroupKind,
  type OfficeGroup,
  type OfficePacket,
  type OfficePlace,
} from '../offices'
import type { RouteGraph } from '../routeGraph'
import { roomSigns } from '../roomSigns'
import { studyRooms } from '../studyRooms'

export interface VenuePlace {
  /** Stays the same between packages: `group/bookstore`, `mark/aed-05`, `room/1/07-240`. */
  id: string
  name: string
  kind: GroupKind | MarkKind | 'study-room' | 'room'
  /** What the kind is called. */
  type: string
  short?: string
  /** Other words it is found by. */
  words?: string[]
  /** The room or rooms it is in, the main one first. */
  rooms?: string[]
  building?: string
  floor?: Storey
  /** The drawing's own metres on that floor. */
  at?: [number, number]
  /** What directions to it are asked for by. Without it nobody is sent there. */
  walk?: string
  /** How far its directions stop from it, when that is not its own door. */
  stops?: number
  /** Its other places, such as a second counter in another building. */
  others?: Pick<VenuePlace, 'rooms' | 'building' | 'floor' | 'at' | 'walk'>[]
  logo?: string
  icon?: string
  url?: string
  phone?: string
  note?: string
  /** Where it is, in words, when the map does not know. */
  where?: string
  hours?: OfficeGroup['hours']
  links?: { title: string; url: string }[]
  /** The way a sign or a board looks, in degrees from north. */
  faces?: number
  /** Seats of a study room. */
  seats?: number
}
export interface VenueClimb {
  /** As an outage names it: `lift:Lift 04`. */
  id: string
  at: Climb['at']
  kind: Climb['kind']
  label: string
  floors: Storey[]
}
export interface Venue {
  format: 'pgmaps-venue'
  version: 1
  id: string
  name: string
  timeZone: string
  /** The day UNBC's own pages were read for the directory. */
  directory: string
  /** Which way the top of the drawing looks, in degrees from north. */
  up: number
  buildings: Record<string, string>
  places: VenuePlace[]
  climbs: VenueClimb[]
}

type Listed = CampusMapData & { modelRooms: ModelRoom[] }
/** A stop partway along a path is said to the nearest few centimetres, which keeps the code that carries it small. */
const walkKey = (place: Destination) =>
  indoors(place) ? place.key : place.id.replace(/@([\d.]+)$/, (_, t: string) => '@' + Number(t).toFixed(4))
const kept = <T extends object>(place: T): T =>
  Object.fromEntries(Object.entries(place).filter(([, v]) => v !== undefined && !(Array.isArray(v) && !v.length))) as T

/** The building a room number starts with. */
const numbered = (number: string) => /^(\d\d)-/.exec(number)?.[1]
function whereIs(place: OfficePlace): Pick<VenuePlace, 'building' | 'floor' | 'at'> {
  if ('number' in place) return { building: numbered(place.number), floor: place.floor, at: [place.at[0], place.at[1]] }
  if (indoors(place)) return { building: place.building, floor: place.floor, at: [place.local[0], place.local[1]] }
  if (!isFacility(place)) return {}
  const at = destinations.find((d) => d.id === place.id)?.at
  return { building: place.facility, floor: place.level, at: at && [at[0], at[1]] }
}

export function venuePlaces(
  campus: Listed,
  {
    packet,
    marks,
    stats,
    graph,
  }: { packet: OfficePacket; marks: readonly CampusMark[]; stats?: CampusStats; graph: RouteGraph },
): VenuePlace[] {
  const offices = officeDirectory(packet, campus)
  const wayTo = (place: OfficePlace | undefined) =>
    place && ('number' in place ? offices.wayIn(place) : (place as Destination))

  const groups = packet.groups.map((group): VenuePlace => {
    const main = offices.mainOf({ group })
    const way = wayTo(main)
    return {
      id: 'group/' + group.id,
      name: group.name,
      kind: group.kind,
      type: groupKinds[group.kind],
      short: group.short,
      words: group.aka,
      rooms: [...new Set([...(main ? [placeNumber(main)] : []), ...(group.rooms ?? []).map(({ room }) => room)])],
      ...(main && whereIs(main)),
      walk: way && walkKey(way),
      others: group.together
        ? undefined
        : offices.floorsOf({ group }).flatMap((places) =>
            places.flatMap((place) => {
              const own = place === main ? undefined : wayTo(place)
              return own ? [{ rooms: [placeNumber(place)], ...whereIs(place), walk: walkKey(own) }] : []
            }),
          ),
      logo: group.logo,
      icon: group.icon,
      url: group.url,
      phone: group.phone,
      note: group.note,
      where: main ? undefined : group.place,
      hours: group.hours,
      links: group.links,
    }
  })

  const small = marks.map((mark): VenuePlace => {
    const { label, words } = markKinds[mark.kind]
    const end = markEnd(mark, campus, stats)
    const way = end?.place
    return {
      id: 'mark/' + mark.id,
      name: mark.name,
      kind: mark.kind,
      type: label,
      words: words ? [label, ...words.split(' ')] : [label],
      rooms: mark.room ? [mark.room] : undefined,
      building: mark.building,
      floor: onFloor(mark) ? mark.floor : undefined,
      at: onFloor(mark) ? mark.at : undefined,
      walk: way && walkKey(way),
      stops: way && end?.metres !== undefined ? Math.round(end.metres) : undefined,
      logo: mark.logo,
      note: mark.note,
      faces: mark.faces,
    }
  })

  const rooms = new Map<string, VenuePlace>()
  const room = (floor: string, number: string, place: Omit<VenuePlace, 'id'>) => {
    const id = `room/${floor}/${number}`
    // The network also has a few stops that are no room, such as the landing of a ramp.
    if (/^\d\d-/.test(number) && !rooms.has(id)) rooms.set(id, { id, ...place })
  }
  const study = new Map(studyRooms.map((r) => [r.room, r]))
  const keys = [
    ...graph.places.map((p) => p.key),
    ...['05', '09'].flatMap((b) => campus.directory.search(b + '-', 10_000).map((p) => p.key)),
  ]
  for (const key of new Set(keys)) {
    const place = campus.directory.get(key)
    if (!place) continue
    // The packaged list writes some as "07-240 · Bookstore".
    const number = place.name.split(' · ')[0]
    const bookable = study.get(number)
    room(place.floor, number, {
      name: bookable?.name ?? roomSigns.get(number)?.name ?? (place.description || number),
      kind: bookable ? 'study-room' : 'room',
      type: bookable ? 'Library study room' : 'Room',
      rooms: [number],
      building: place.building,
      floor: place.floor,
      at: [place.local[0], place.local[1]],
      walk: key,
      seats: bookable?.seats,
    })
  }
  for (const { id, level, at, name } of destinations)
    room(level, id, {
      name,
      kind: 'room',
      type: 'Room',
      rooms: [id],
      building: level.slice(0, 2),
      floor: level,
      at: [at[0], at[1]],
      walk: id,
    })
  // Rooms the map has only a location for, where somebody can be walked to their door.
  for (const place of campus.modelRooms) {
    const way = offices.wayIn(place)
    if (!way || hallSpots.some((spot) => spot.place === place.number)) continue
    room(place.floor, place.number, {
      name: roomSigns.get(place.number)?.name ?? place.number,
      kind: 'room',
      type: 'Room',
      rooms: [place.number],
      building: numbered(place.number),
      floor: place.floor,
      at: [place.at[0], place.at[1]],
      walk: walkKey(way),
    })
  }
  return [...groups, ...small, ...rooms.values()].map(kept)
}

export const venueClimbs = (graph: RouteGraph): VenueClimb[] =>
  campusClimbs(graph).map(({ at, kind, label, stops }) => ({
    id: climbKey(at),
    at,
    kind,
    label,
    floors: stops.map((s) => s.floor),
  }))

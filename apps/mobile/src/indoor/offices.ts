import packet from '@/pages/dev-indoor-maps/campus-directory.json?raw'
import { floorName } from '@/pages/dev-indoor-maps/campus'
import { facilityPlace, isFacility, levels } from '@/pages/dev-indoor-maps/facilityRoutes'
import { readableHours } from '@/pages/dev-indoor-maps/hoursText'
import { bookingPage, type StudyRoom } from '@/pages/dev-indoor-maps/libraryFeed'
import type { ModelRoom } from '@/pages/dev-indoor-maps/modelNumbers'
import {
  groupKinds,
  officeDirectory,
  officeKey,
  officeName,
  placeNumber,
  profileUrl,
  type GroupKind,
  type OfficeEntry,
  type OfficePlace,
} from '@/pages/dev-indoor-maps/offices'
import { serviceAdvice } from '@/pages/dev-indoor-maps/serviceAdvice'
import { visitorSearch } from '@/pages/dev-indoor-maps/visitorSearch'
import { hoursText } from '@/pages/dev-indoor-maps/openHours'
import { studyRoom, studyRooms } from '@/pages/dev-indoor-maps/studyRooms.ts'
import type { CampusMapData, Destination as CampusPlace } from '@/pages/dev-indoor-maps/campusJourney'
import type { Destination, FoundRoom, OfficeRow, Occupants } from './model'

/**
 * The web page's directory of offices, services, groups and people, as rows the phone can list. It runs
 * beside the campus drawing, which holds the room index each entry is joined to.
 */
export function campusOffices(campus: CampusMapData, rooms: ModelRoom[], located: (place: CampusPlace) => Destination) {
  const offices = officeDirectory(JSON.parse(packet), { ...campus, modelRooms: rooms })
  const destination = (place?: OfficePlace) => (place && !('number' in place) ? located(place) : undefined)
  const where = (place: OfficePlace) =>
    placeNumber(place) +
    ' · ' +
    (isFacility(place) ? levels[place.level] : 'floor' in place ? floorName(place.floor) : '')

  function goal(place?: OfficePlace): Pick<OfficeRow, 'place' | 'location' | 'way'> {
    if (!place) return {}
    return 'number' in place
      ? { location: place, way: destination(offices.wayIn(place)) }
      : { place: destination(place) }
  }
  /** Without `at` the row is part of a list that stays open, where "Open until" would go stale. */
  function row(entry: OfficeEntry, at?: Date): OfficeRow {
    const { group, person } = entry
    const place = offices.mainOf(entry)
    const hours = at && readableHours(group?.hours)
    const listed = group ? group.rooms?.[0]?.room : person.rooms[0]
    return {
      key: officeKey(entry),
      name: group?.short ? group.short + ' · ' + group.name : officeName(entry),
      detail: [
        group ? groupKinds[group.kind] : (person.titles[0] ?? 'UNBC'),
        place ? where(place) : (listed ?? (group ? group.place : (person.campus ?? person.office)) ?? 'No room listed'),
        hours && hoursText(hours, at),
      ]
        .filter(Boolean)
        .join(' · '),
      person: !!person,
      url: group ? group.url : profileUrl(person),
      ...goal(place),
    }
  }
  const study = ({ id, name, room, seats }: StudyRoom): OfficeRow => ({
    key: 'study/' + id,
    name,
    detail: 'Library study room · ' + room + ' · ' + seats + ' seats',
    person: false,
    url: bookingPage(id),
    booking: true,
    ...goal(offices.placeOf(room)),
  })
  const found = (room: ModelRoom): FoundRoom => ({ ...room, way: destination(offices.wayIn(room)) })
  return {
    found,
    service: (to: CampusPlace, departure?: number, minutes?: number) => serviceAdvice(offices, to, departure, minutes),
    lookup(query: string, at = new Date()) {
      const { places, locations, rows, term, code, roomFirst, mapOnly, suggestion } = visitorSearch(
        campus,
        rooms,
        query,
        offices,
      )
      return {
        places: places.slice(0, 35).map(located),
        locations: locations.map(found),
        offices: rows.map((entry) => row(entry, at)),
        term,
        code,
        roomFirst,
        mapOnly,
        suggestion,
      }
    },
    /** Every group by kind, then the Library's study rooms, each with the page that books it. */
    browse(): { title: string; rows: OfficeRow[] }[] {
      return [
        ...(Object.keys(groupKinds) as GroupKind[]).map((kind) => ({
          title: groupKinds[kind],
          rows: offices.ofKind(kind).map((group) => row({ group })),
        })),
        {
          title: 'Library study rooms',
          rows: studyRooms.map(study),
        },
      ]
    },
    /** Who is at the place on show, and the way to a place that has only a location. */
    here(key: string, at = new Date()): Occupants {
      const [floor, number] = key.split('/')
      const place =
        campus.floors.flatMap((f) => (f === floor ? (campus.directory.pick(number, f) ?? []) : []))[0] ??
        rooms.find((room) => room.floor === floor && room.number === number) ??
        facilityPlace(campus.network, number)
      return {
        key,
        rows: [
          ...(place ? offices.here(place).map((entry) => row(entry, at)) : []),
          ...[studyRoom(number)].flatMap((room) => (room ? [study(room)] : [])),
        ],
        way: place && destination(offices.wayIn(place)),
      }
    },
  }
}
export type CampusOffices = ReturnType<typeof campusOffices>

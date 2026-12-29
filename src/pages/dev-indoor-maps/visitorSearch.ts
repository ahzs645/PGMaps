import { indoors, type CampusMapData, type Destination } from './campusJourney'
import { exactModelNumber, findModelRooms, placeDescription, type ModelRoom } from './modelNumbers'
import { officeName, placeKey, placeNumber, type OfficePlace, type Offices } from './offices'
import { searchMapPlaces } from './placeSearch'

const aliases = new Map([
  ['bathroom', 'washroom'],
  ['bathrooms', 'washroom'],
  ['restroom', 'washroom'],
  ['toilet', 'washroom'],
  ['bus stop', 'bus shelter'],
  ['lift', 'elevator'],
  ['lifts', 'elevator'],
])
const names = ['Library', 'Weller Library', 'Coffee', 'Bookstore', 'Washroom', 'Medical Clinic', 'Parking Services']

/** Suggest one edit or transposition to a public label. Never guess a person's name or a route endpoint. */
function closeTo(a: string, b: string): boolean {
  if (a === b || Math.abs(a.length - b.length) > 1) return false
  if (a.length > b.length) return closeTo(b, a)
  let i = 0
  while (i < a.length && a[i] === b[i]) i++
  if (a.length < b.length) return a.slice(i) === b.slice(i + 1)
  return (
    a.slice(i + 1) === b.slice(i + 1) || (a[i] === b[i + 1] && a[i + 1] === b[i] && a.slice(i + 2) === b.slice(i + 2))
  )
}

/** A five digit number can split two ways. Only expand compact codes that identify a known number. */
function numbers(text: string) {
  const value = text.toUpperCase().replace(/^ROOM\s+/, '')
  const separate = /^(\d{1,2})[\s-]+(\d{3,4}[A-Z]?)$/.exec(value)
  if (separate) return [separate[1].padStart(2, '0') + '-' + separate[2]]
  if (!/^\d{4,6}[A-Z]?$/.test(value)) return []
  return [1, 2].flatMap((cut) =>
    /^\d{3,4}[A-Z]?$/.test(value.slice(cut)) ? [value.slice(0, cut).padStart(2, '0') + '-' + value.slice(cut)] : [],
  )
}

export function routeEndpoint(place: OfficePlace | undefined, offices: Offices) {
  return place && 'number' in place ? offices.wayIn(place) : place
}

/** Directory, signs, drawing and services share the same interpretation in Find and both directions fields. */
export function visitorSearch(campus: CampusMapData, rooms: ModelRoom[], query: string, offices?: Offices) {
  const input = query.trim().replace(/\s+/g, ' ')
  const key = input.toLowerCase()
  const candidates = numbers(input)
  const match = (number: string) => {
    const places = searchMapPlaces(campus, number).filter((place) => placeNumber(place) === number)
    const locations = findModelRooms(rooms, number).filter((room) => exactModelNumber(room, number))
    return { number, places, locations }
  }
  const hits = candidates.map(match).filter(({ places, locations }) => places.length || locations.length)
  const term = hits.length === 1 ? hits[0].number : (aliases.get(key) ?? input)
  const corrected = /^\d{1,2}[- ]\d{2,3}o$/.test(key) && !hits.length ? numbers(key.slice(0, -1) + '0')[0] : undefined
  const suggestion =
    corrected && match(corrected).places.length ? corrected : names.find((name) => closeTo(key, name.toLowerCase()))
  const code = candidates.length > 0 || !!corrected
  const locations = code ? hits.flatMap((hit) => hit.locations) : findModelRooms(rooms, term)
  const exact = locations.filter((room) => exactModelNumber(room, term))
  // A complete number (including an unknown one) must not suggest a different building with a similar suffix.
  const places: Destination[] = code
    ? hits.flatMap((hit) => hit.places)
    : term && !exact.length
      ? searchMapPlaces(campus, term)
      : []
  const entries =
    term && offices
      ? code
        ? hits.flatMap(({ places, locations }) => [...places, ...locations].flatMap(offices.at))
        : offices.search(term)
      : []
  const unique = [...new Set(entries)]
  // Keep the numbered result when the directory would show the same desk twice. A second desk reached
  // through it (such as Parking through the Bookstore) and people with the same room remain distinct.
  const clean = (name: string) =>
    name
      .toLowerCase()
      .replace(/^unbc /, '')
      .replace(/\s*·\s*/g, ' ')
      .trim()
  const rows = offices
    ? unique.filter((entry) => {
        const group = entry.group
        if (!group || group.front) return true
        const room = offices.mainOf(entry)
        if (!room) return true
        const labels = [clean(group.name), clean(group.short ?? '')]
        return !places.some((place) => {
          if (!indoors(place) || placeKey(place) !== placeKey(room)) return false
          const label = clean(placeDescription(place))
          if (labels.includes(label)) return true
          // A desk can match through its entrance alone (Printing Office). Keep the service when
          // its own name matched (Weller Library), ahead of other offices mentioning that desk.
          const desk = group.rooms?.find((item) => item.room === place.name)?.what
          return !!desk && clean(desk) === label && !labels.some((name) => name.includes(clean(term)))
        })
      })
    : unique
  // Keep an exact room ahead of other directory entries that merely share its words.
  const typed = term.toLowerCase()
  const named = places.filter((item) => indoors(item) && item.description.toLowerCase() === typed)
  const namedRoom =
    named.length === 1 && !rows.some((entry) => officeName(entry).toLowerCase() === typed) ? named[0] : undefined
  const mapOnly =
    !places.length && exact.length && exact.every((room) => !offices?.wayIn(room))
      ? exact[0].number + ' is a map location only. Directions unavailable.'
      : undefined
  return {
    term,
    places,
    locations,
    exact,
    mapOnly,
    code,
    entries: unique,
    rows,
    namedRoom,
    roomFirst: code || !!namedRoom,
    suggestion: !entries.length && !locations.length && !places.length ? suggestion : undefined,
  }
}

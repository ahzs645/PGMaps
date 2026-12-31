/**
 * Everything the trip knows of in its areas by what it is, whether a day goes there or not: its places, its things to
 * do and what its guides put on the map. Pure and DOM-free.
 */
import { haversineKm } from '../geo'
import { DAY_COLOURS } from '../trips/model'
import { thingAt } from './drives'
import type { LngLat, TripOptions } from './model'
import { nearestArea, tripPlaces } from './places'
import { tripGuides } from './library'
import type { ResolvedTrip } from './resolve'
import { tripThings } from './things'
import { TO_DO_KINDS } from './toDo'

export interface Found {
  id: string
  title: string
  category: string
  area?: string
  at: LngLat
  words?: string
  place?: string
  thing?: string
  guide?: string
}

const plain = (name: string) =>
  name
    .normalize('NFD')
    .replace(/\p{M}/gu, '')
    .toLowerCase()
    .replace(/[^\p{L}\p{N}]+/gu, '')
/** "Spa LaQua" and "Spa LaQua, Tokyo Dome City". */
export const sameName = (a: string, b: string) => samePlain(plain(a), plain(b))
function samePlain(a: string, b: string) {
  const [short, long] = a.length < b.length ? [a, b] : [b, a]
  return !!short && (short === long || (short.length > 4 && long.startsWith(short)))
}

export function exploreList(trip: TripOptions): Found[] {
  const things = tripThings(trip)
  const found: Found[] = []
  for (const [id, { name, kind = 'sight', at, area, note, category: own }] of Object.entries(tripPlaces(trip))) {
    if (kind === 'station' || kind === 'pier' || kind === 'stay') continue
    // A thing that is this place says more about it. A day out that only starts here does not.
    const thing = things.find(({ place, title }) => place === id && sameName(title, name))
    const { category = '', summary: words = note } = thing ?? {}
    // A "City day" says how a day is spent there, not what the place is.
    const what = category && !/ day$/i.test(category) ? category : (own ?? TO_DO_KINDS[kind])
    found.push({ id: `place:${id}`, title: name, category: what, area, at, words, place: id, thing: thing?.id })
  }
  const add = (item: Omit<Found, 'area'>, area = nearestArea(trip, item.at)) => {
    if (!found.some(({ title }) => sameName(title, item.title))) found.push({ ...item, area })
  }
  for (const thing of things) {
    const at = thingAt(trip, thing)
    const { id, title, category, summary: words, place, areas } = thing
    if (at && !place) add({ id: `thing:${id}`, title, category, at, words, thing: id }, areas?.[0])
  }
  for (const { id: guide, parts = [] } of tripGuides(trip))
    for (const part of parts)
      if (part.type === 'cards')
        for (const { title, text: words, at } of part.cards)
          if (at)
            add({ id: `guide:${guide}/${title}`, title, category: part.title ?? 'From the guides', at, words, guide })
  return found.sort((a, b) => a.title.localeCompare(b.title))
}

/** Finds what the trip has already, by its name or by where it stands. Made once for a list, asked for thousands. */
export function finderOf(found: Found[]): (place: { name: string; at: LngLat }) => Found | undefined {
  const known = found.map((item) => ({ item, name: plain(item.title) }))
  return ({ name, at }) => {
    const words = plain(name)
    return known.find(({ item, name: own }) => {
      if (samePlain(own, words)) return true
      if (Math.abs(item.at[1] - at[1]) > 0.02) return false
      const km = haversineKm(item.at[1], item.at[0], at[1], at[0])
      // "Bamboo grove" and "Arashiyama Bamboo Grove", which is drawn by its middle.
      return km < 0.04 || (km < 1 && own.length > 7 && words.endsWith(own))
    })?.item
  }
}

/** The ids of those that a day goes to. */
export function plannedIds(now: ResolvedTrip, found: Found[]): Set<string> {
  const steps = now.days.flatMap(({ plan }) => plan?.timeline ?? [])
  const places = new Set(steps.map(({ place }) => place))
  const things = new Set([
    ...steps.map(({ thing }) => thing),
    ...now.days.flatMap((day) => day.things.map(({ id }) => id)),
  ])
  return new Set(
    found.flatMap(({ id, place, thing }) => ((place && places.has(place)) || (thing && things.has(thing)) ? [id] : [])),
  )
}

/** What places near by are called too, so that one kind has one colour whoever knows of it. */
const COLOURS: Record<string, string> = {
  Sight: '#2563eb',
  'Temple or shrine': '#dc2626',
  Museum: '#92400e',
  Park: '#15803d',
  View: '#0f766e',
  Bath: '#0891b2',
  'Theme park': '#9333ea',
  Food: '#ea580c',
  Shopping: '#db2777',
}
/** A colour for each category, its own or the next that is left. */
export function categoryColours(categories: string[]): Map<string, string> {
  const spare = DAY_COLOURS.filter((colour) => !Object.values(COLOURS).includes(colour))
  let next = 0
  return new Map(
    [...new Set(categories)].map((name) => [
      name,
      Object.hasOwn(COLOURS, name) ? COLOURS[name] : spare[next++ % spare.length],
    ]),
  )
}

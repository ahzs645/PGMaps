/**
 * What the trip is for, without its hours: every place its days go to and everything somebody starred, each once, with
 * the days it is on. Stations, check-ins and other errands are left out. Pure and DOM-free.
 */
import { thingAt } from './drives'
import type { LngLat, TripOptions } from './model'
import { areasByHeading, nearestArea, tripPlaces } from './places'
import type { ResolvedTrip } from './resolve'
import { findThing, tripThings } from './things'

export interface ToDo {
  id: string
  title: string
  /** What to do there, in the words of its first day. */
  words?: string
  /** "Sight", "Food", "Theme park". */
  kind: string
  area?: string
  at?: LngLat
  /** The days it is on, by index. Empty while it is only wanted. */
  days: number[]
  place?: string
  thing?: string
}

export const TO_DO_KINDS = { sight: 'Sight', food: 'Food', shop: 'Shopping', stay: 'Stay' } as const
const kindOf = (kind: string | undefined) =>
  Object.hasOwn(TO_DO_KINDS, kind ?? '') ? TO_DO_KINDS[kind as keyof typeof TO_DO_KINDS] : 'Sight'

export function toDoList(trip: TripOptions, now: ResolvedTrip): ToDo[] {
  const places = tripPlaces(trip)
  const list = new Map<string, ToDo>()
  const stays = new Map<string, ToDo>()
  const add = (to: Map<string, ToDo>, item: Omit<ToDo, 'days'>, day?: number) => {
    const known = to.get(item.id) ?? { ...item, days: [] }
    if (day !== undefined && !known.days.includes(day)) known.days.push(day)
    to.set(item.id, known)
  }
  const ofPlace = (id: string, label = ''): Omit<ToDo, 'days'> => {
    const { name, at, area, kind } = places[id]
    const words = label.split(' · ').slice(1).join(' · ')
    return { id: `place:${id}`, title: name, words: words || undefined, kind: kindOf(kind), area, at, place: id }
  }
  const ofThing = (id: string): Omit<ToDo, 'days'> | undefined => {
    const thing = findThing(trip, id)
    if (!thing) return undefined
    const at = thingAt(trip, thing)
    const area = (thing.place && places[thing.place]?.area) || thing.areas?.[0] || (at && nearestArea(trip, at))
    const { title, summary: words, category: kind, place } = thing
    return { id: place ? `place:${place}` : `thing:${id}`, title, words, kind, area, at, place, thing: id }
  }

  for (const { index, plan, things } of now.days) {
    const visits = (plan?.timeline ?? []).filter(({ kind, place }) => kind === 'visit' && place && places[place])
    for (const { place = '', label, thing } of visits) {
      const { kind } = places[place]
      if (kind === 'station' || kind === 'pier') continue
      if (kind === 'stay' && !thing) {
        add(stays, ofPlace(place, label), index)
        continue
      }
      // Something with one place of its own goes by its own name: "Universal Studios Japan", not "USJ gates".
      const alone = thing && visits.every((visit) => visit.thing !== thing || visit.place === place)
      const named = alone && findThing(trip, thing)?.place === place ? ofThing(thing) : undefined
      add(list, named ?? { ...ofPlace(place, label), ...(thing ? { thing } : {}) }, index)
    }
    for (const { id } of things) {
      const item = visits.some(({ thing }) => thing === id) ? undefined : ofThing(id)
      if (item) add(list, item, index)
    }
  }
  // Things before places: one that is both can be put on a day.
  for (const { id } of tripThings(trip)) {
    const item = trip.work.wantThings.includes(id) ? ofThing(id) : undefined
    if (item) add(list, item)
  }
  for (const id of trip.work.wants) if (places[id]) add(list, ofPlace(id))
  // Somewhere with nothing else to do is there for the place it sleeps, such as an inn with a bath.
  const busy = new Set([...list.values()].map(({ area }) => area))
  for (const stay of stays.values()) if (stay.area && !busy.has(stay.area)) list.set(stay.id, stay)
  // Days first, in order. What has no day yet comes after them.
  const first = ({ days }: ToDo) => days[0] ?? Infinity
  return [...list.values()].sort((a, b) => (first(a) === first(b) ? 0 : first(a) - first(b)))
}

export interface ToDoGroup {
  name: string
  /** The country or region an area is in, where the trip has several. */
  heading?: string
  items: ToDo[]
}

const ELSEWHERE = 'On the way'

/** The list by city, in the order the trip gets there, or by what kind of thing it is. */
export function toDoGroups(trip: TripOptions, items: ToDo[], by: 'area' | 'kind'): ToDoGroup[] {
  const key = (item: ToDo) => (by === 'kind' ? item.kind : (item.area ?? ELSEWHERE))
  const groups = [...new Set(items.map(key))].map(
    (name): ToDoGroup => ({ name, items: items.filter((item) => key(item) === name) }),
  )
  if (by === 'kind') return groups.sort((a, b) => b.items.length - a.items.length)
  // Under headings one region stays together, even when the trip comes back to it.
  const sections = areasByHeading(trip)
  if (sections.length < 2) return groups
  const within = (name: string) => sections.find(({ areas }) => areas.includes(name))?.heading
  const order = [...new Set(groups.map(({ name }) => within(name)))]
  return groups
    .map((group) => ({ ...group, heading: within(group.name) }))
    .sort((a, b) => order.indexOf(a.heading) - order.indexOf(b.heading))
}

/** "Day 2", "Days 1 to 3 and 11". */
export function daysWords(days: number[]): string {
  const sorted = [...new Set(days)].sort((a, b) => a - b)
  if (!sorted.length) return ''
  const runs: [number, number][] = []
  for (const day of sorted) {
    const last = runs.at(-1)
    if (last && last[1] === day - 1) last[1] = day
    else runs.push([day, day])
  }
  const words = runs.map(([from, to]) => (from === to ? `${from + 1}` : `${from + 1} to ${to + 1}`))
  return `${sorted.length === 1 ? 'Day' : 'Days'} ${words.length > 1 ? `${words.slice(0, -1).join(', ')} and ${words.at(-1)}` : words[0]}`
}

/**
 * Where a trip goes and how to get about: its places by area, which of them people want to go to, every way between two
 * of them, and so how well each stay sits. Pure and DOM-free.
 */
import type {
  JourneyStep,
  LngLat,
  TripDecision,
  TripJourney,
  TripOption,
  TripOptions,
  TripPlace,
  Vehicle,
} from './model'

/** Remembers a result for one trip. An edit makes a new trip, so nothing here goes stale. */
function once<T>(work: (trip: TripOptions) => T): (trip: TripOptions) => T {
  const known = new WeakMap<TripOptions, T>()
  return (trip) => {
    if (!known.has(trip)) known.set(trip, work(trip))
    return known.get(trip) as T
  }
}

// --- Places --------------------------------------------------------------------------------------

/** The places in the file and the ones people added. */
export const tripPlaces = once((trip): Record<string, TripPlace> => ({ ...trip.places, ...trip.work.places }))

export function placeOf(trip: TripOptions, id: string): TripPlace {
  const places = tripPlaces(trip)
  if (!Object.hasOwn(places, id)) throw Error(`No place "${id}". List the places of an area to see their ids.`)
  return places[id]
}

const RADIUS_KM = 6371
/** As the crow flies. */
export function kmBetween([lng1, lat1]: LngLat, [lng2, lat2]: LngLat): number {
  const rad = Math.PI / 180
  const a =
    Math.sin(((lat2 - lat1) * rad) / 2) ** 2 +
    Math.cos(lat1 * rad) * Math.cos(lat2 * rad) * Math.sin(((lng2 - lng1) * rad) / 2) ** 2
  return 2 * RADIUS_KM * Math.asin(Math.sqrt(a))
}

/** Areas in the order the trip gets to them: those of its decisions, then of its places. */
export const tripAreas = once((trip): string[] => [
  ...new Set(
    [
      ...[...trip.decisions, ...trip.work.decisions].flatMap(({ id, area, options }) => [
        area,
        ...[...options, ...(trip.work.options[id] ?? [])].map((option) => option.area),
      ]),
      ...Object.values(tripPlaces(trip)).map(({ area }) => area),
    ].flatMap((area) => (area ? [area] : [])),
  ),
])

/** The region, island or country an area is in, where somebody said so. */
export const headingOf = (trip: TripOptions, area: string | undefined): string | undefined =>
  [...(trip.work.areas ?? []), ...(trip.areas ?? [])].find(({ name }) => name === area)?.within

/** Areas under their headings, in the trip's order. One list without a heading while there are not two to tell apart. */
export function areasByHeading(trip: TripOptions): { heading?: string; areas: string[] }[] {
  const areas = tripAreas(trip)
  const headings = [...new Set(areas.map((area) => headingOf(trip, area)))]
  if (headings.filter(Boolean).length < 2) return [{ areas }]
  return headings.map((heading) => ({ heading, areas: areas.filter((area) => headingOf(trip, area) === heading) }))
}

const NEAR_AREA_KM = 40
/** The area of the closest place that has one, if any is close. */
export function nearestArea(trip: TripOptions, at: LngLat): string | undefined {
  let best: { area?: string; km: number } = { km: NEAR_AREA_KM }
  for (const place of Object.values(tripPlaces(trip))) {
    const km = place.area ? kmBetween(at, place.at) : Infinity
    if (km < best.km) best = { area: place.area, km }
  }
  return best.area
}

/** Where a stay is: its decision says, or its options are near places that do. */
export function areaOf(trip: TripOptions, decision: TripDecision): string | undefined {
  if (decision.area) return decision.area
  const at = decision.options.find((option) => option.at)?.at
  return at && nearestArea(trip, at)
}

export interface AreaPlace extends TripPlace {
  id: string
  wanted: boolean
  added: boolean
}
/** Everything in an area but its stays, wanted ones first and stations last. */
export function areaPlaces(trip: TripOptions, area: string): AreaPlace[] {
  const wants = new Set(trip.work.wants)
  const rank = ({ kind, wanted }: AreaPlace) => (isStop(kind) ? 2 : wanted ? 0 : 1)
  return Object.entries(tripPlaces(trip))
    .filter(([, place]) => place.area === area && place.kind !== 'stay')
    .map(([id, place]) => ({ ...place, id, wanted: wants.has(id), added: Object.hasOwn(trip.work.places, id) }))
    .sort((a, b) => rank(a) - rank(b) || a.name.localeCompare(b.name))
}
const isStop = (kind: TripPlace['kind']) => kind === 'station' || kind === 'pier'

/**
 * What the stays of an area are weighed by: the places somebody wants to go to, or while none is picked there, every
 * one but the stations.
 */
export function wantedPlaces(trip: TripOptions, area: string): AreaPlace[] {
  const places = areaPlaces(trip, area)
  const picked = places.filter(({ wanted }) => wanted)
  return picked.length ? picked : places.filter(({ kind }) => !isStop(kind))
}

// --- Ways of getting about -----------------------------------------------------------------------

/** The journeys in the file, at the positions its days name, then the ones people added. */
export const tripJourneys = once((trip): TripJourney[] => [...trip.journeys, ...trip.work.journeys])

export interface Way {
  /** Position in `tripJourneys`. */
  index: number
  journey: TripJourney
  /** It was worked out in the other direction, which takes about as long. */
  back: boolean
}

/** Every way that starts or ends at a place, by the place at its other end. */
const waysByPlace = once((trip) => {
  const ends = new Map<string, Map<string, Way[]>>()
  const add = (from: string, to: string, way: Way) => {
    const there = ends.get(from) ?? new Map<string, Way[]>()
    ends.set(from, there.set(to, [...(there.get(to) ?? []), way]))
  }
  tripJourneys(trip).forEach((journey, index) => {
    if (journey.from === journey.to || !(journey.minutes > 0)) return
    add(journey.from, journey.to, { index, journey, back: false })
    add(journey.to, journey.from, { index, journey, back: true })
  })
  return ends
})

const sameWay = ({ steps, title }: TripJourney) =>
  JSON.stringify([title, steps.map(({ mode, line, minutes }) => [mode, line, minutes])])

/** The ways from one place to another, quickest first. One worked out the other way round only fills a gap. */
export function waysBetween(trip: TripOptions, from: string, to: string): Way[] {
  const all = waysByPlace(trip).get(from)?.get(to) ?? []
  const out = all.filter(({ back }) => !back)
  const names = new Set(out.map(({ journey }) => wayName(journey)))
  const seen = new Set<string>()
  return [...out, ...all.filter(({ back, journey }) => back && !names.has(wayName(journey)))]
    .filter(({ journey }) => {
      const key = sameWay(journey)
      return !seen.has(key) && seen.add(key)
    })
    .sort((a, b) => a.journey.minutes - b.journey.minutes)
}

/** "Ferry", "JR Loop + Chuo Line", "On foot". */
export function wayName({ title, steps }: Pick<TripJourney, 'title' | 'steps'>): string {
  if (title) return title
  const lines = steps.flatMap(({ mode, line, label }) => (mode === 'ride' ? [line ?? label] : []))
  return [...new Set(lines)].join(' + ') || 'On foot'
}

export function minutesBy({ steps }: Pick<TripJourney, 'steps'>): Record<JourneyStep['mode'], number> {
  const by = { walk: 0, wait: 0, ride: 0 }
  for (const { mode, minutes } of steps) by[mode] += minutes
  return by
}

export interface Destination {
  id: string
  place: TripPlace
  ways: Way[]
}
/** Everywhere there is a known way to from a place, quickest first. */
export function destinations(trip: TripOptions, from: string): Destination[] {
  const places = tripPlaces(trip)
  return [...(waysByPlace(trip).get(from)?.keys() ?? [])]
    .filter((id) => Object.hasOwn(places, id))
    .map((id) => ({ id, place: places[id], ways: waysBetween(trip, from, id) }))
    .sort((a, b) => a.ways[0].journey.minutes - b.ways[0].journey.minutes)
}

export interface Station {
  id: string
  place: TripPlace
  /** The lines this trip's journeys use there. */
  lines: { name: string; colour?: string }[]
}
/** The stations and piers, each with the lines that journeys take there. */
export const tripStations = once((trip): Station[] => {
  const lines = new Map<string, Map<string, string | undefined>>()
  for (const { steps } of tripJourneys(trip))
    for (const { mode, line, colour, from, to } of steps) {
      if (mode !== 'ride' || !line) continue
      for (const stop of [from, to]) if (stop) lines.set(stop, (lines.get(stop) ?? new Map()).set(line, colour))
    }
  return Object.entries(tripPlaces(trip)).flatMap(([id, place]) =>
    isStop(place.kind) || (!place.kind && lines.has(id))
      ? [{ id, place, lines: [...(lines.get(id) ?? [])].map(([name, colour]) => ({ name, colour })) }]
      : [],
  )
})

export interface RideLine {
  name: string
  colour?: string
  vehicle?: Vehicle
  /** The stations this trip uses on it, from one end to the other. */
  stops: string[]
}
/** The lines the trip's journeys ride, in the order they come up. */
export const rideLines = once((trip): RideLine[] => {
  const places = tripPlaces(trip)
  const lines = new Map<string, RideLine>()
  for (const { steps } of tripJourneys(trip))
    for (const { mode, line, colour, vehicle, from, to } of steps) {
      if (mode !== 'ride' || !line) continue
      const known = lines.get(line) ?? { name: line, colour, vehicle, stops: [] }
      lines.set(line, known)
      for (const stop of [from, to])
        if (stop && Object.hasOwn(places, stop) && !known.stops.includes(stop)) known.stops.push(stop)
    }
  // The two farthest apart are its ends, near enough, and the others lie by how far along they are.
  for (const line of lines.values()) {
    let ends: [LngLat, LngLat] | undefined
    let most = 0
    for (const a of line.stops)
      for (const b of line.stops) {
        const km = kmBetween(places[a].at, places[b].at)
        if (km > most) [most, ends] = [km, [places[a].at, places[b].at]]
      }
    if (!ends) continue
    const [[ax, ay], [bx, by]] = ends
    const along = (id: string) => (places[id].at[0] - ax) * (bx - ax) + (places[id].at[1] - ay) * (by - ay)
    line.stops.sort((a, b) => along(a) - along(b))
  }
  return [...lines.values()]
})

// --- How far things are --------------------------------------------------------------------------

const ROUNDABOUT = 1.3
const WALK_KMH = 4.6
/** On foot, streets not being straight. */
export const walkMinutes = (km: number) => Math.max(1, Math.round((km * ROUNDABOUT * 60) / WALK_KMH))
const WALKABLE = 20
/** By car: slow for the first and last kilometres, then about 85 km/h on the highway. */
const driveMinutes = (km: number) => {
  const road = km * ROUNDABOUT
  return (Math.min(road, 10) / 45 + Math.max(0, road - 10) / 85) * 60
}

/** Every known journey as distance and minutes, for guessing the others. */
const samples = once((trip) => {
  const places = tripPlaces(trip)
  return tripJourneys(trip).flatMap(({ from, to, minutes }) => {
    const [a, b] = [places[from], places[to]]
    const km = a && b ? kmBetween(a.at, b.at) : 0
    return km > 0.5 && minutes > 0 ? [{ km, minutes }] : []
  })
})

/** Minutes for a distance nobody looked up: what journeys of about that length take on this trip. */
export function guessMinutes(trip: TripOptions, km: number): number {
  if (walkMinutes(km) <= WALKABLE) return walkMinutes(km)
  const off = (other: { km: number }) => Math.abs(Math.log(other.km / km))
  const like = samples(trip)
    .filter((other) => off(other) < Math.log(3))
    .sort((a, b) => off(a) - off(b))
    .slice(0, 9)
    .map(({ minutes, km: length }) => (minutes / length) * km)
    .sort((a, b) => a - b)
  if (like.length) return Math.round(like[Math.floor(like.length / 2)])
  // Ten minutes to get to a line and wait, then about 20 km/h.
  return Math.round(trip.byCar ? driveMinutes(km) : 10 + km * 3)
}

export interface Reach {
  /** The place reached. */
  id: string
  name: string
  minutes: number
  /** `known`: a journey in the trip. `near`: one from or to next door, plus the walk. `guess`: by distance alone. */
  how: 'known' | 'near' | 'guess'
  /** Position in `tripJourneys`, unless it is a guess. */
  journey?: number
  fare?: number
  /** The place next door it goes by. */
  by?: string
}

const NEXT_DOOR_KM = 1
/** The same building. */
const SAME_KM = 0.05
/** The quickest way from a point to a place, looked up where it can be. */
export function reach(trip: TripOptions, from: { place?: string; at?: LngLat }, to: string): Reach | null {
  const places = tripPlaces(trip)
  const target = places[to]
  const start = from.at ?? (from.place ? places[from.place]?.at : undefined)
  if (!target) return null
  const base = { id: to, name: target.name }
  const direct = from.place ? waysBetween(trip, from.place, to)[0] : undefined
  if (direct) {
    const { minutes, fare } = direct.journey
    return { ...base, minutes, how: 'known', journey: direct.index, ...(fare === undefined ? {} : { fare }) }
  }
  if (!start) return null
  const km = kmBetween(start, target.at)
  if (from.place === to || km < SAME_KM) return { ...base, minutes: 0, how: 'known' }
  const around = (at: LngLat, self?: string) =>
    Object.entries(places).flatMap(([id, place]) => {
      const km = kmBetween(at, place.at)
      return id === self || km > NEXT_DOOR_KM ? [] : [{ id, walk: km < SAME_KM ? 0 : walkMinutes(km) }]
    })
  const starts = [...(from.place ? [{ id: from.place, walk: 0 }] : []), ...around(start, from.place)]
  const ends = [{ id: to, walk: 0 }, ...around(target.at, to)]
  const onFoot = walkMinutes(km)
  let best: Reach = { ...base, minutes: guessMinutes(trip, km), how: 'guess' }
  let looked = false
  for (const a of starts)
    for (const b of ends) {
      const way = waysBetween(trip, a.id, b.id)[0]
      const minutes = way && a.walk + way.journey.minutes + b.walk
      if (!way || (looked && minutes >= best.minutes)) continue
      looked = true
      const { fare } = way.journey
      best = {
        ...base,
        minutes,
        how: 'near',
        journey: way.index,
        ...(fare === undefined ? {} : { fare }),
        by: places[a.walk || !b.walk ? a.id : b.id]?.name,
      }
    }
  return onFoot <= WALKABLE && onFoot < best.minutes ? { ...base, minutes: onFoot, how: 'guess' } : best
}

export interface StayReach {
  /** Average one-way minutes to the wanted places. */
  average: number
  farthest: Reach
  to: Reach[]
  /** How many of them were looked up from this very stay. */
  known: number
}

/** How far a stay is from what people want to go to. Null for anything else, or with nowhere to go. */
export function stayReach(trip: TripOptions, option: TripOption, wanted: Pick<AreaPlace, 'id'>[]): StayReach | null {
  const to = wanted
    .flatMap(({ id }) => reach(trip, option, id) ?? [])
    .sort((a, b) => a.minutes - b.minutes || a.name.localeCompare(b.name))
  if (!to.length) return null
  return {
    average: Math.round(to.reduce((n, { minutes }) => n + minutes, 0) / to.length),
    farthest: to[to.length - 1],
    to,
    known: to.filter(({ how }) => how === 'known').length,
  }
}

/** Every option of a stay by how far it is from the places wanted in its area. */
export function staysByReach(trip: TripOptions, decision: TripDecision): Map<string, StayReach> {
  const area = decision.kind === 'stay' ? areaOf(trip, decision) : undefined
  const wanted = area ? wantedPlaces(trip, area) : []
  return new Map(
    decision.options.flatMap((option) => {
      const found = stayReach(trip, option, wanted)
      return found ? [[option.id, found] as const] : []
    }),
  )
}

const NEARBY_MINUTES = 15
export interface Near {
  /** Of its place, or of its option for a stay. */
  id: string
  /** The decision a stay is an option of. */
  decision?: string
  name: string
  at: LngLat
  minutes: number
}
/** The stays being weighed and the places a walk away from a point, closest first and each name once. */
export function nearby(trip: TripOptions, at: LngLat): { stays: Near[]; places: Near[] } {
  const close = (things: (Omit<Near, 'minutes' | 'at'> & { at?: LngLat })[]) => {
    const found = new Map<string, Near>()
    for (const thing of things) {
      const minutes = thing.at ? walkMinutes(kmBetween(at, thing.at)) : Infinity
      if (thing.at && minutes <= NEARBY_MINUTES && minutes < (found.get(thing.name)?.minutes ?? Infinity))
        found.set(thing.name, { ...thing, at: thing.at, minutes })
    }
    return [...found.values()].sort((a, b) => a.minutes - b.minutes)
  }
  const stays = [...trip.decisions, ...trip.work.decisions].flatMap((decision) =>
    decision.kind === 'stay'
      ? [...decision.options, ...(trip.work.options[decision.id] ?? [])].map((option) => ({
          id: option.id,
          decision: decision.id,
          name: option.title,
          at: option.at,
        }))
      : [],
  )
  return {
    stays: close(stays),
    places: close(
      Object.entries(tripPlaces(trip))
        .filter(([, { kind }]) => kind !== 'stay' && !isStop(kind))
        .map(([id, { name, at: there }]) => ({ id, name, at: there })),
    ),
  }
}

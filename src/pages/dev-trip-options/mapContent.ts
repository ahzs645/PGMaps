/** What the trip options map draws, worked out from the trip alone. Pure. */
import { shown, shownChange } from '@/lib/tripOptions/currency'
import { changesBed, thingAt } from '@/lib/tripOptions/drives'
import { duration } from '@/lib/tripOptions/format'
import type { LngLat, TripDecision, TripOptions } from '@/lib/tripOptions/model'
import {
  areaPlaces,
  destinations,
  tripJourneys,
  tripPlaces,
  tripStations,
  wantedPlaces,
  wayName,
  waysBetween,
  type AreaPlace,
  type StayReach,
} from '@/lib/tripOptions/places'
import { findThing } from '@/lib/tripOptions/things'
import type { OptionPrice, ResolvedDay, ResolvedTrip } from '@/lib/tripOptions/resolve'
import { letterOf, sightsOn, stopsOnWay } from '@/lib/tripOptions/trains'
import { dayColour } from '@/lib/trips/model'
import { layerOf, type Layer } from './display'

export interface Line {
  id: string
  coordinates: LngLat[]
  colour: string
  walk?: boolean
  /** Position of its journey in `tripJourneys`, and which step of it this is. */
  way?: number
  part?: number
  /** The day it stands for, with the whole trip shown. */
  day?: number
  faint?: boolean
  /** What turns it off on the map. A way nobody drew has none. */
  layer?: Layer
  /** It is there to look at beside the places, and the map does not go to it. */
  backdrop?: boolean
  /** It runs back along another ride of its journey, so each is drawn to the right of the track. */
  beside?: boolean
  /** What it says under the pointer. */
  title: string
  words?: string
}
export interface PlacePin {
  id: string
  name: string
  at: LngLat
  day: number
  /** Its turn that day, with one day shown. */
  order?: number
}
export interface OptionPin {
  id: string
  title: string
  at: LngLat
  label: string
  words: string
  chosen: boolean
  out: boolean
  amount: number
}

const WALK_COLOUR = '#64748b'
const RIDE_COLOUR = '#334155'

/** How far apart two points are, only to compare. */
export const apart = ([x, y]: LngLat, [lng, lat]: LngLat) =>
  Math.hypot((x - lng) * Math.cos((y * Math.PI) / 180), y - lat)
/** One line may be drawn for both directions: it is turned to run the way the ride does. */
function runsFrom(line: LngLat[], from: LngLat | undefined, to: LngLat | undefined): LngLat[] {
  if (!from || !to) return line
  const [first, last] = [line[0], line[line.length - 1]]
  return apart(from, last) + apart(to, first) < apart(from, first) + apart(to, last) ? [...line].reverse() : line
}

/** A journey step by step in the colour of each line, or a straight line where nobody drew it. */
export function wayLines(trip: TripOptions, index: number, id = 'way', faint?: boolean): Line[] {
  const journey = tripJourneys(trip)[index]
  if (!journey) return []
  const places = tripPlaces(trip)
  const between = (from?: string, to?: string) =>
    from && to && places[from] && places[to] ? `${places[from].name} to ${places[to].name}` : ''
  const lines = journey.steps.flatMap((step, part): Line[] => {
    const drawn = step.path === undefined ? undefined : trip.paths[step.path]
    if (!drawn || drawn.length < 2) return []
    const coordinates = runsFrom(drawn, places[step.from ?? '']?.at, places[step.to ?? '']?.at)
    const walk = step.mode === 'walk'
    return [
      {
        id: `${id}-${index}-${part}`,
        coordinates,
        walk,
        colour: walk ? WALK_COLOUR : (step.colour ?? RIDE_COLOUR),
        way: index,
        part,
        layer: walk ? 'walk' : layerOf(step.vehicle),
        faint,
        title: walk ? step.label : (step.line ?? step.label),
        words: [between(step.from, step.to), duration(step.minutes)].filter(Boolean).join(', '),
      },
    ]
  })
  if (lines.length) return lines
  const [from, to] = [places[journey.from], places[journey.to]]
  if (!from || !to) return []
  return [
    {
      id: `${id}-${index}`,
      coordinates: [from.at, to.at],
      walk: true,
      colour: journey.steps.find(({ mode }) => mode === 'ride')?.colour ?? RIDE_COLOUR,
      way: index,
      faint,
      title: wayName(journey),
      words: `${between(journey.from, journey.to)}, ${duration(journey.minutes)}`,
    },
  ]
}

/** Degrees: about 40 m, the width of a few tracks. */
const NEAR = 0.0004
/** The squares a line passes and which way it heads in each. */
function passes({ coordinates }: Line): Map<string, [number, number]> {
  const squares = new Map<string, [number, number]>()
  for (const [index, [lng, lat]] of coordinates.slice(1).entries()) {
    const [x, y] = coordinates[index]
    const steps = Math.max(1, Math.ceil(Math.hypot(lng - x, lat - y) / NEAR))
    for (let step = 0; step < steps; step++)
      squares.set(
        [
          Math.round((x + ((lng - x) * step) / steps) / NEAR),
          Math.round((y + ((lat - y) * step) / steps) / NEAR),
        ].join(),
        [lng - x, lat - y],
      )
  }
  return squares
}
/**
 * One stop back to change to a train that then comes past again would be one line on the map. Such rides are drawn side
 * by side.
 */
function sideBySide(lines: Line[]): Line[] {
  const rides = lines.filter(({ walk }) => !walk)
  if (rides.length < 2) return lines
  const squares = new Map(rides.map((line) => [line, passes(line)]))
  const back = new Set<Line>()
  for (const [index, one] of rides.entries())
    for (const other of rides.slice(index + 1)) {
      const taken = squares.get(other)!
      let shared = 0
      for (const [square, [dx, dy]] of squares.get(one)!) {
        const [x, y] = square.split(',').map(Number)
        const against = [-1, 0, 1].some((i) =>
          [-1, 0, 1].some((j) => {
            const way = taken.get(`${x + i},${y + j}`)
            return way && way[0] * dx + way[1] * dy < 0
          }),
        )
        if (against) shared += 1
      }
      // A few squares are only a station both of them stop at.
      if (shared > 10) back.add(one).add(other)
    }
  return back.size ? lines.map((line) => (back.has(line) ? { ...line, beside: true } : line)) : lines
}

const dayWays = (trip: TripOptions, day: ResolvedDay): Line[][] =>
  (day.plan?.journeys ?? []).map(({ journey }, index) => wayLines(trip, journey, `${day.index}-${index}`))
/** A day's rides and walks one by one in their line's colour. */
export const dayLines = (trip: TripOptions, day: ResolvedDay): Line[] => dayWays(trip, day).flatMap(sideBySide)

/** One line of the network, the ways between two places with the open one on top, or the quickest to everywhere. */
export function travelLines(
  trip: TripOptions,
  { from, to, way, line }: { from?: string; to?: string; way?: number; line?: string },
): Line[] {
  if (line) return railLines(trip, line)
  if (!from) return []
  if (!to) return destinations(trip, from).flatMap(({ ways }) => wayLines(trip, ways[0].index, 'all', true))
  const ways = waysBetween(trip, from, to)
  const open = ways.find(({ index }) => index === way) ?? ways[0]
  return [
    ...ways.filter((item) => item !== open).flatMap(({ index }) => wayLines(trip, index, 'way', true)),
    ...(open ? sideBySide(wayLines(trip, open.index, 'open')) : []),
  ]
}

/** From a stay to each place it is weighed by, where the way is known. */
export const reachLines = (trip: TripOptions, reach: StayReach | undefined): Line[] =>
  (reach?.to ?? []).flatMap(({ journey }) => (journey === undefined ? [] : wayLines(trip, journey, 'reach')))

/**
 * A trip by car without its roads: a straight dashed line from bed to bed through the day's stops, and a pin for each.
 * Days that know their journeys draw those instead.
 */
export function drives(
  trip: TripOptions,
  now: ResolvedTrip,
  days: ResolvedDay[],
): { lines: Line[]; places: PlacePin[] } {
  if (!trip.byCar) return { lines: [], places: [] }
  const places = new Map<string, PlacePin>()
  const pin = (name: string, at: LngLat, day: number) => {
    const id = `drive-${at.join()}`
    if (!places.has(id)) places.set(id, { id, name, at, day })
    return at
  }
  const lines = days.flatMap(({ index, plan, things }): Line[] => {
    const [before, after] = [now.beds[index - 1] ?? null, now.beds[index]]
    const start = before?.at && pin(before.area ?? 'Night', before.at, index - 1)
    const stops = things.flatMap(({ id }) => {
      const thing = findThing(trip, id)
      const at = thing && thingAt(trip, thing)
      return at ? [{ at: pin(thing.title, at, index), stop: things.find((item) => item.id === id)?.stop }] : []
    })
    const end = after?.at && pin(after.area ?? 'Night', after.at, index)
    if (!start || !end || !changesBed(before, after) || plan?.journeys?.length) return []
    const via = stops.flatMap(({ at, stop }) => (stop ? [at] : []))
    return [
      {
        id: `drive-${index}`,
        coordinates: [start, ...via, end],
        colour: dayColour(index),
        walk: true,
        // With the whole trip shown it stands for its day, as the other lines do.
        day: days.length > 1 ? index : undefined,
        title: `Day ${index + 1}`,
        words: 'By car, drawn straight',
      },
    ]
  })
  return { lines, places: [...places.values()] }
}

export interface SpotPin {
  id: string
  name: string
  at: LngLat
  kind: 'place' | 'station' | 'end' | 'picked' | 'stop' | 'sight'
  /** The letter of a stop in the steps of the way that is open. */
  letter?: string
  wanted?: boolean
  /** What it is by category, where the days are left out. */
  colour?: string
  words?: string
}
const isStop = ({ kind }: AreaPlace) => kind === 'station' || kind === 'pier'

export const areaPins = (trip: TripOptions, area: string | undefined, wantedOnly = false): SpotPin[] =>
  !area
    ? []
    : (wantedOnly ? wantedPlaces(trip, area) : areaPlaces(trip, area).filter((place) => !isStop(place))).map(
        ({ id, name, at, wanted, note }) => ({ id, name, at, kind: 'place', wanted, words: note }),
      )

export const stationPins = (trip: TripOptions, area?: string): SpotPin[] =>
  tripStations(trip)
    .filter(({ place }) => !area || !place.area || place.area === area)
    .map(({ id, place, lines }) => ({
      id,
      name: place.name,
      at: place.at,
      kind: 'station',
      words: lines.map(({ name }) => name).join(', ') || undefined,
    }))

/** Where a way gets on, changes and gets off, lettered as in its steps. */
export function stopPins(trip: TripOptions, way: number): SpotPin[] {
  const places = tripPlaces(trip)
  const journey = tripJourneys(trip)[way]
  return (journey ? stopsOnWay(journey) : []).flatMap((id, index) =>
    places[id] ? [{ id, name: places[id].name, at: places[id].at, kind: 'stop', letter: letterOf(index) }] : [],
  )
}

/** What there is to look out for along some journeys. */
export const sightPins = (trip: TripOptions, ways: number[]): SpotPin[] => {
  const steps = ways.flatMap((way) => tripJourneys(trip)[way]?.steps ?? [])
  const seen = new Map(steps.flatMap((step) => sightsOn(trip, step)).map((sight) => [sight.id, sight]))
  return [...seen.values()].map(({ id, name, at, note }) => ({ id, name, at, kind: 'sight', words: note }))
}

/** Every station a day gets on or off at. */
export function dayStops(trip: TripOptions, day: ResolvedDay): SpotPin[] {
  const stops = new Set((day.plan?.journeys ?? []).flatMap(({ journey }) => stopsOnWay(tripJourneys(trip)[journey])))
  return stationPins(trip).filter(({ id }) => stops.has(id))
}

/** Both ends of the way looked at, or its start and everywhere it can go. */
export function endPins(trip: TripOptions, { from, to }: { from?: string; to?: string }): SpotPin[] {
  const places = tripPlaces(trip)
  const pin = (id: string, words?: string): SpotPin[] =>
    places[id] ? [{ id, name: places[id].name, at: places[id].at, kind: 'end', words }] : []
  if (!from) return []
  if (to) return [...pin(from), ...pin(to)]
  return [
    ...pin(from),
    ...destinations(trip, from).map(
      ({ id, place, ways }): SpotPin => ({
        id,
        name: place.name,
        at: place.at,
        kind: 'place',
        words: duration(ways[0].journey.minutes),
      }),
    ),
  ]
}

/** Every day in its own colour, along the ways it takes. */
export const tripLines = (trip: TripOptions, now: ResolvedTrip): Line[] =>
  now.days.flatMap((day) =>
    dayWays(trip, day)
      .flat()
      .map(({ id, coordinates, part, layer }) => ({
        id: `day-${id}`,
        coordinates,
        layer,
        // Straight from one place to another, where nobody drew the way.
        walk: part === undefined,
        colour: dayColour(day.index),
        day: day.index,
        title: `Day ${day.index + 1}`,
        words: day.plan?.title,
      })),
  )

/** Every ride and walk of the plan, each stretch once, to lie behind the places. */
export function plannedRoutes(trip: TripOptions, now: ResolvedTrip): Line[] {
  const drawn = new Set<number>()
  return now.days.flatMap((day) =>
    dayWays(trip, day)
      .flat()
      .flatMap((line) => {
        const path = line.part === undefined ? undefined : tripJourneys(trip)[line.way ?? -1]?.steps[line.part]?.path
        if (path === undefined || drawn.has(path)) return []
        drawn.add(path)
        return [{ ...line, backdrop: true }]
      }),
  )
}

/** Everywhere the trip rides one line, each stretch once. */
export function railLines(trip: TripOptions, name: string): Line[] {
  const drawn = new Set<number>()
  return tripJourneys(trip).flatMap((journey, index) =>
    wayLines(trip, index, 'line').filter(({ part }) => {
      const step = part === undefined ? undefined : journey.steps[part]
      if (step?.line !== name || step.path === undefined || drawn.has(step.path)) return false
      return drawn.add(step.path)
    }),
  )
}

/** The places visited, each once, numbered when one day is shown. */
export function placePins(trip: TripOptions, days: ResolvedDay[]): PlacePin[] {
  const pins = new Map<string, PlacePin>()
  for (const day of days)
    for (const { kind, place } of day.plan?.timeline ?? []) {
      const found = kind === 'visit' && place ? trip.places[place] : undefined
      if (!found || !place || pins.has(place)) continue
      pins.set(place, {
        id: place,
        name: found.name,
        at: found.at,
        day: day.index,
        order: days.length === 1 ? pins.size + 1 : undefined,
      })
    }
  return [...pins.values()]
}

/** One pin a building: several rates of one hotel share a point, and the chosen or the cheapest speaks for them. */
export function optionPins(trip: TripOptions, decision: TripDecision, rows: OptionPrice[]): OptionPin[] {
  const at = new Map<string, OptionPrice[]>()
  for (const row of rows)
    if (row.option.at) at.set(row.option.at.join(), [...(at.get(row.option.at.join()) ?? []), row])
  const marks = trip.work.marks[decision.id] ?? {}
  return [...at.values()].map((group) => {
    const live = group.filter(({ option }) => marks[option.id] !== 'out')
    const row =
      group.find(({ chosen }) => chosen) ?? (live.length ? live : group).reduce((a, b) => (b.total < a.total ? b : a))
    return {
      id: row.option.id,
      title: row.option.title,
      at: row.option.at!,
      label: shown(trip, row.own),
      amount: row.own,
      words: row.chosen ? 'In the plan' : `${shownChange(trip, row.change)} for the trip`,
      chosen: row.chosen,
      out: !row.chosen && !live.length,
    }
  })
}

export function boundsOf(points: LngLat[]): [LngLat, LngLat] | null {
  if (!points.length) return null
  const [lng, lat] = [points.map((point) => point[0]), points.map((point) => point[1])]
  return [
    [Math.min(...lng), Math.min(...lat)],
    [Math.max(...lng), Math.max(...lat)],
  ]
}

/** A price on the map: of one stay, or of several whose prices would cover each other. */
export interface PriceLabel {
  pins: OptionPin[]
  /** The one it speaks for: the only one, or the cheapest still in the running. */
  lead: OptionPin
  at: LngLat
  text: string
  /** Pixels down from its point, to clear a label that has to stay where it is. */
  shift: number
}

const LABEL_HEIGHT = 29
const widthOf = (text: string) => text.length * 6.6 + 24
/** Pixels at a zoom, as the map lays them out (Web Mercator, tiles of 512). */
const pixelsAt = ([lng, lat]: LngLat, zoom: number): [number, number] => {
  const world = 512 * 2 ** zoom
  const sin = Math.sin((lat * Math.PI) / 180)
  return [(lng / 360 + 0.5) * world, (0.5 - Math.log((1 + sin) / (1 - sin)) / (4 * Math.PI)) * world]
}

/**
 * The prices as they can be read at a zoom. Any that would overlap become one, "4 from ¥56,160", and come apart again
 * on zooming in. The chosen and the open option (`alone`) keep their own label, and the others make room for it.
 */
export function priceLabels(pins: OptionPin[], zoom: number, alone: string | null): PriceLabel[] {
  const label = (group: OptionPin[]): PriceLabel => {
    const live = group.filter((pin) => !pin.out)
    const lead = (live.length ? live : group).reduce((a, b) => (b.amount < a.amount ? b : a))
    const mean = (axis: 0 | 1) => group.reduce((sum, pin) => sum + pin.at[axis], 0) / group.length
    return {
      pins: group,
      lead,
      at: group.length > 1 ? [mean(0), mean(1)] : lead.at,
      text: group.length > 1 ? `${group.length} from ${lead.label}` : lead.label,
      shift: 0,
    }
  }
  const cover = (a: PriceLabel, b: PriceLabel) => {
    const [[ax, ay], [bx, by]] = [pixelsAt(a.at, zoom), pixelsAt(b.at, zoom)]
    return (
      Math.abs(ax - bx) < (widthOf(a.text) + widthOf(b.text)) / 2 &&
      Math.abs(ay + a.shift - by - b.shift) < LABEL_HEIGHT
    )
  }
  const own = (pin: OptionPin) => pin.chosen || pin.id === alone
  const placed = pins.filter(own).map((pin) => label([pin]))
  const rest = pins.filter((pin) => !own(pin)).map((pin) => label([pin]))
  for (let i = 0; i < rest.length; ) {
    const other = rest.findIndex((item, j) => j > i && cover(rest[i], item))
    if (other < 0) {
      i += 1
      continue
    }
    rest[i] = label([...rest[i].pins, ...rest[other].pins])
    rest.splice(other, 1)
    // The new one is wider and elsewhere, so it can reach one passed before.
    i = 0
  }
  for (const item of [...placed.splice(1), ...rest]) {
    const free = [0, 1, -1, 2, -2, 3, -3].find(
      (step) => !placed.some((other) => cover({ ...item, shift: step * LABEL_HEIGHT }, other)),
    )
    placed.push({ ...item, shift: (free ?? 0) * LABEL_HEIGHT })
  }
  return placed
}

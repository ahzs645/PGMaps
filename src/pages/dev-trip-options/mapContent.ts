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
  waysBetween,
  type AreaPlace,
  type StayReach,
} from '@/lib/tripOptions/places'
import { findThing } from '@/lib/tripOptions/things'
import type { OptionPrice, ResolvedDay, ResolvedTrip } from '@/lib/tripOptions/resolve'
import { dayColour } from '@/lib/trips/model'

export interface Line {
  id: string
  coordinates: LngLat[]
  colour: string
  walk?: boolean
  /** Position of its journey in `tripJourneys`, to open when it is clicked. */
  way?: number
  faint?: boolean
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

/** A journey step by step in the colour of each line, or a straight line where nobody drew it. */
export function wayLines(trip: TripOptions, index: number, id = 'way', faint?: boolean): Line[] {
  const journey = tripJourneys(trip)[index]
  if (!journey) return []
  const lines = journey.steps.flatMap((step, part): Line[] => {
    const coordinates = step.path === undefined ? undefined : trip.paths[step.path]
    if (!coordinates || coordinates.length < 2) return []
    const walk = step.mode === 'walk'
    const colour = walk ? WALK_COLOUR : (step.colour ?? RIDE_COLOUR)
    return [{ id: `${id}-${index}-${part}`, coordinates, walk, colour, way: index, faint }]
  })
  if (lines.length) return lines
  const places = tripPlaces(trip)
  const [from, to] = [places[journey.from], places[journey.to]]
  if (!from || !to) return []
  const colour = journey.steps.find(({ mode }) => mode === 'ride')?.colour ?? RIDE_COLOUR
  return [{ id: `${id}-${index}`, coordinates: [from.at, to.at], walk: true, colour, way: index, faint }]
}

/** A day's rides and walks one by one in their line's colour. */
export const dayLines = (trip: TripOptions, day: ResolvedDay): Line[] =>
  (day.plan?.journeys ?? []).flatMap(({ journey }, index) => wayLines(trip, journey, `${day.index}-${index}`))

/** The ways between two places with the open one on top, or the quickest to everywhere from the first. */
export function travelLines(
  trip: TripOptions,
  { from, to, way }: { from?: string; to?: string; way?: number },
): Line[] {
  if (!from) return []
  if (!to) return destinations(trip, from).flatMap(({ ways }) => wayLines(trip, ways[0].index, 'all', true))
  const ways = waysBetween(trip, from, to)
  const open = ways.find(({ index }) => index === way) ?? ways[0]
  return [
    ...ways.filter((item) => item !== open).flatMap(({ index }) => wayLines(trip, index, 'way', true)),
    ...(open ? wayLines(trip, open.index, 'open') : []),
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
    return [{ id: `drive-${index}`, coordinates: [start, ...via, end], colour: dayColour(index), walk: true }]
  })
  return { lines, places: [...places.values()] }
}

export interface SpotPin {
  id: string
  name: string
  at: LngLat
  kind: 'place' | 'station' | 'end' | 'picked'
  wanted?: boolean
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

/** Every day as one line in its own colour. */
export const tripLines = (trip: TripOptions, now: ResolvedTrip): Line[] =>
  now.days.flatMap((day) => {
    const coordinates = dayLines(trip, day).flatMap((line) => line.coordinates)
    return coordinates.length > 1 ? [{ id: `day-${day.index}`, coordinates, colour: dayColour(day.index) }] : []
  })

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

/** What the trip options map draws, worked out from the trip alone. Pure. */
import { money, signed } from '@/lib/tripOptions/format'
import type { LngLat, TripDecision, TripOptions } from '@/lib/tripOptions/model'
import type { OptionPrice, ResolvedDay, ResolvedTrip } from '@/lib/tripOptions/resolve'
import { dayColour } from '@/lib/trips/model'

export interface Line {
  id: string
  coordinates: LngLat[]
  colour: string
  walk?: boolean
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
}

/** A day's rides and walks one by one in their line's colour. */
export function dayLines(trip: TripOptions, day: ResolvedDay): Line[] {
  return (day.plan?.journeys ?? []).flatMap(({ journey }, index) =>
    (trip.journeys[journey]?.steps ?? []).flatMap((step, part): Line[] => {
      const coordinates = step.path === undefined ? undefined : trip.paths[step.path]
      if (!coordinates || coordinates.length < 2) return []
      const walk = step.mode === 'walk'
      return [
        {
          id: `${day.index}-${index}-${part}`,
          coordinates,
          walk,
          colour: walk ? '#64748b' : (step.colour ?? '#334155'),
        },
      ]
    }),
  )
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
      label: money(row.own, trip.currency),
      words: row.chosen ? 'In the plan' : `${signed(row.change, trip.currency)} for the trip`,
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

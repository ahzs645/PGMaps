/**
 * What a list and the map point at together: a place, a stretch of a way, a day or a train line. Clicking its row finds
 * it on the map, and clicking it on the map finds its row. Pure.
 */
import type { DayPlan, LngLat, TimelineStep, TripDecision, TripOptions } from '@/lib/tripOptions/model'
import { tripJourneys } from '@/lib/tripOptions/places'
import { findOption, minutesOf } from '@/lib/tripOptions/resolve'
import type { Line } from './mapContent'

export interface Mark {
  /** The same for everything that means the same, so its row and its pin light up as one. */
  key: string
  name?: string
  at?: LngLat
  /** Its lines: those of a journey by its position in `tripJourneys`, maybe one step of it, or of a day. */
  way?: number
  part?: number
  day?: number
  /** Everything in it, for a city: the map goes to all of them. */
  within?: LngLat[]
}

export const placeMark = (id: string, { name, at }: { name: string; at: LngLat }): Mark => ({
  key: `place:${id}`,
  name,
  at,
})
export const wayMark = (way: number, part?: number): Mark => ({ key: `way:${way}:${part ?? 'all'}`, way, part })
export const areaMark = (name: string, within: LngLat[]): Mark | undefined =>
  within.length ? { key: `area:${name}`, name, within } : undefined
export const dayMark = (day: number): Mark => ({ key: `day:${day}`, day })

/** Something seen from a ride: where it is, with the stretch it is seen from. */
export const sightMark = (sight: { id: string; name: string; at: LngLat }, way: number, part: number): Mark => ({
  ...placeMark(sight.id, sight),
  way,
  part,
})

/** Whether a line is what is pointed at. */
export function isMarked(mark: Mark | null | undefined, line: Pick<Line, 'way' | 'part' | 'day'>): boolean {
  if (!mark || (mark.way === undefined && mark.day === undefined)) return false
  return (
    (mark.way === undefined || mark.way === line.way) &&
    (mark.part === undefined || mark.part === line.part) &&
    (mark.day === undefined || mark.day === line.day)
  )
}

/** A step of a way, where somebody drew it. Waiting has no line. */
export const stepMark = (trip: TripOptions, way: number, part: number): Mark | undefined => {
  const step = tripJourneys(trip)[way]?.steps[part]
  return step && step.mode !== 'wait' && step.path !== undefined ? wayMark(way, part) : undefined
}

/**
 * What an hour of a day is on the map: the place visited, or the part of a journey that is under way then. A day only
 * says when each journey leaves, so its steps are counted off from there.
 */
export function hourMark(
  trip: TripOptions,
  plan: Pick<DayPlan, 'journeys'>,
  { kind, place, from, to }: TimelineStep,
): Mark | undefined {
  if (kind === 'visit') return place && trip.places[place] ? placeMark(place, trip.places[place]) : undefined
  const [start, end] = [minutesOf(from), minutesOf(to)]
  for (const { journey, depart } of plan.journeys ?? []) {
    let time = minutesOf(depart)
    const parts: Mark[] = []
    for (const [part, step] of (tripJourneys(trip)[journey]?.steps ?? []).entries()) {
      const mark = time < end && time + step.minutes > start && stepMark(trip, journey, part)
      if (mark) parts.push(mark)
      time += step.minutes
    }
    if (parts.length) return parts.length === 1 ? parts[0] : wayMark(journey)
  }
  return undefined
}

/** Where a decision shows on the map: what is chosen for it, or else its day. */
export function decisionMark(chosen: Record<string, string>, decision: TripDecision) {
  const option = findOption(decision, chosen[decision.id])
  if (option?.at) return placeMark(option.place ?? `${decision.id}/${option.id}`, { name: option.title, at: option.at })
  return decision.day === undefined ? undefined : dayMark(decision.day)
}

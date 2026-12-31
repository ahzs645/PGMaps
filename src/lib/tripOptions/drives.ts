/**
 * Days between two nights: the drive from one bed to the next, and what can be seen on the way without going back to
 * either. Pure and DOM-free.
 */
import { duration } from './format'
import type { DayPlan, LngLat, TimelineStep, TripOptions, TripThing } from './model'
import { guessMinutes, kmBetween, reach, tripPlaces, waysBetween } from './places'

/** Where a night is slept. */
export interface Bed {
  area?: string
  place?: string
  at?: LngLat
}

/** Two beds closer than this are the same town. */
const SAME_TOWN_KM = 5
/** Whether a day goes from one place to sleep to another. */
export const changesBed = (before: Bed | null, after: Bed | null): boolean =>
  !!before &&
  !!after &&
  (before.area !== after.area || (!!before.at && !!after.at && kmBetween(before.at, after.at) > SAME_TOWN_KM))

export const thingAt = (trip: TripOptions, thing: TripThing): LngLat | undefined =>
  thing.at ?? (thing.place ? tripPlaces(trip)[thing.place]?.at : undefined)

/** A stop on the way may also be a day out, this far from a bed in a straight line. */
const DAY_OUT_KM = 80
export function goesFrom(trip: TripOptions, thing: TripThing | undefined, bed: Bed | null): boolean {
  if (!bed || !thing) return !!bed
  if (thing.areas) return !bed.area || thing.areas.includes(bed.area)
  if (!thing.onTheWay) return true
  const at = thingAt(trip, thing)
  return !!at && !!bed.at && kmBetween(bed.at, at) <= DAY_OUT_KM
}

/** Two drives closer than this to a stop both pass it, such as there and back on one road. */
const OTHER_DRIVE_KM = 15

export interface Stop {
  /** How far along the drive it is, from 0 to 1. */
  share: number
  /** Minutes it adds to the drive, without the time there. */
  detour: number
  /** It is too far off the road between the two. */
  off: boolean
}

/** Minutes from one bed to the next: a journey of the trip, or a guess by distance. */
function between(trip: TripOptions, before: Bed, after: Bed): number | undefined {
  const known = after.place ? reach(trip, before, after.place) : null
  if (known && known.how !== 'guess') return known.minutes
  return before.at && after.at ? guessMinutes(trip, kmBetween(before.at, after.at)) : undefined
}

/** Kilometres a point adds to the straight line between two beds. */
const added = (before: LngLat, at: LngLat, after: LngLat) =>
  kmBetween(before, at) + kmBetween(at, after) - kmBetween(before, after)

/** The least a point adds to any drive of the trip, and the beds that drive is between. */
export function nearestDrive(beds: (Bed | null)[], at: LngLat): { km: number; before: Bed; after: Bed } | null {
  let best: ReturnType<typeof nearestDrive> = null
  for (const [day, after] of beds.entries()) {
    const before = beds[day - 1] ?? null
    if (!before?.at || !after?.at || !changesBed(before, after)) continue
    const km = added(before.at, at, after.at)
    if (!best || km < best.km) best = { km, before, after }
  }
  return best
}

/** A thing as a stop on the drive of a day. Null when it is not one, or the day stays where it is. */
export function stopOn(trip: TripOptions, thing: TripThing, beds: (Bed | null)[], day: number): Stop | null {
  const [before, after] = [beds[day - 1] ?? null, beds[day] ?? null]
  if (!thing.onTheWay || !before || !after || !changesBed(before, after)) return null
  const at = thingAt(trip, thing)
  const said = thing.travel && 2 * thing.travel.minutes
  if (!at || !before.at || !after.at) return { share: 0.5, detour: said ?? 0, off: false }
  const [to, on, all] = [kmBetween(before.at, at), kmBetween(at, after.at), kmBetween(before.at, after.at)]
  const guessed = guessMinutes(trip, to) + guessMinutes(trip, on) - (between(trip, before, after) ?? 0)
  return {
    share: to / Math.max(0.1, to + on),
    detour: said ?? Math.max(0, guessed),
    // Roads bend, so a stop can look far from a straight line and still be on the road.
    // One just past a bed looks close to both its drives, and is on the one that it adds least to.
    off: to + on - all > Math.max(30, all * 0.35) || to + on - all - (nearestDrive(beds, at)?.km ?? 0) > OTHER_DRIVE_KM,
  }
}

const START = 9 * 60
const clock = (minutes: number) =>
  [Math.floor(minutes / 60), Math.round(minutes % 60)].map((part) => String(part).padStart(2, '0')).join(':')

/**
 * The drive of a day nothing is written for, on a trip by car. It says "about" when no journey of the trip has it.
 */
export function driveDay(trip: TripOptions, before: Bed | null, after: Bed | null): DayPlan | null {
  if (!trip.byCar || !before || !after || !changesBed(before, after)) return null
  const long = between(trip, before, after)
  const way = before.place && after.place ? waysBetween(trip, before.place, after.place)[0] : undefined
  // A guess to the minute would look like somebody measured it.
  const minutes = long && (way ? long : Math.max(5, Math.round(long / 5) * 5))
  if (!minutes || START + minutes > 24 * 60) return null
  const [from, to] = [before, after].map(
    (bed) => bed.area ?? (bed.place ? tripPlaces(trip)[bed.place]?.name : undefined) ?? 'the next place',
  )
  const step: TimelineStep = {
    from: clock(START),
    to: clock(START + minutes),
    kind: 'travel',
    label: `Drive to ${to}${way ? '' : `, about ${duration(minutes)}`}`,
  }
  const drawn = way && !way.back && way.index < trip.journeys.length
  return {
    title: `${from} to ${to}`,
    timeline: [step],
    ...(drawn ? { journeys: [{ journey: way.index, depart: step.from }] } : {}),
  }
}

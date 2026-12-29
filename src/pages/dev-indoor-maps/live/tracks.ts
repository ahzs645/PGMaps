/**
 * People on the move: a round of walks between rooms as one line through time, where someone is at a moment of it, and
 * the way they have come. The walks are the directions' own. No DOM and no clock.
 */
import type { CampusStats, StatPlace, StatProfile, StatWalk } from '../campusStatsTypes'
import { statPace } from '../campusStatsTypes'
import { type FloorLine, type Storey } from '../mapFloors'
import { chance } from './simulate'

type Point = FloorLine['points'][number]
/** One stretch on one floor, with the seconds at which it starts and ends. */
interface Leg extends FloorLine {
  from: number
  to: number
  /** Metres walked at each point. */
  along: number[]
}
export interface Stop {
  place: StatPlace
  from: number
  to: number
}
export interface Track {
  legs: Leg[]
  stops: Stop[]
  seconds: number
}
export interface Where {
  storey: Storey
  at: Point
  /** On the stairs or in a lift: the floor ahead, and how far along that they are, from 0 to 1. */
  climb?: { storey: Storey; at: Point; share: number }
  /** The room they have stopped at. */
  stop?: StatPlace
}

const measured = (points: readonly Point[]) => {
  let sum = 0
  return points.map(([x, z], i) => (sum += i ? Math.hypot(x - points[i - 1][0], z - points[i - 1][1]) : 0))
}
/** Seconds between two floors, by stairs or by a lift that comes at once. */
const CLIMB = 14

export function trackOf(start: StatPlace, walks: readonly { walk: StatWalk; to: StatPlace; stay: number }[]): Track {
  const legs: Leg[] = []
  const stops: Stop[] = []
  let now = 0
  for (const { walk, to, stay } of walks) {
    walk.line.forEach((line, i) => {
      if (i) now += CLIMB
      const along = measured(line.points)
      const from = now
      now += along[along.length - 1] / statPace.walk
      legs.push({ ...line, along, from, to: now })
    })
    stops.push({ place: to, from: now, to: now + stay })
    now += stay
  }
  if (!legs.length) {
    const at: Point = [...start.at, 0]
    legs.push({ storey: start.storey, points: [at, at], along: [0, 0], from: 0, to: 0 })
  }
  return { legs, stops, seconds: now }
}

/** The part of a leg walked by a moment, ending where the person is. */
function until({ points, along, from, to }: Leg, at: number): Point[] {
  const length = along[along.length - 1]
  const metres = to > from ? length * Math.min(1, Math.max(0, at - from) / (to - from)) : length
  const next = along.findIndex((m) => m >= metres)
  if (next <= 0) return [points[0]]
  const [a, b] = [points[next - 1], points[next]]
  const share = (metres - along[next - 1]) / (along[next] - along[next - 1] || 1)
  const mix = (i: 0 | 1 | 2) => a[i] + share * (b[i] - a[i])
  return [...points.slice(0, next), [mix(0), mix(1), mix(2)]]
}

export function whereAt({ legs, stops }: Track, at: number): Where {
  let i = legs.findIndex((leg) => at < leg.to)
  if (i < 0) i = legs.length - 1
  const leg = legs[i]
  const before = legs[i - 1]
  const stop = stops.find(({ from, to }) => from <= at && at < to)?.place
  if (before && at < leg.from) {
    const last = before.points[before.points.length - 1]
    if (stop || before.storey === leg.storey) return { storey: before.storey, at: last, stop }
    const share = (at - before.to) / (leg.from - before.to || 1)
    // A stay comes before the climb, so a stop's own time is not part of it.
    return { storey: before.storey, at: last, climb: { storey: leg.storey, at: leg.points[0], share } }
  }
  const way = until(leg, at)
  return { storey: leg.storey, at: way[way.length - 1], stop }
}

/** The way walked between two moments, one line for each stretch on a floor. */
export function trailOf({ legs }: Track, since: number, at: number): FloorLine[] {
  return legs
    .filter((leg) => leg.from < at && leg.to > since)
    .map((leg) => {
      const walked = until(leg, at)
      if (leg.from >= since) return { storey: leg.storey, points: walked }
      const skipped = until(leg, since)
      return { storey: leg.storey, points: [skipped[skipped.length - 1], ...walked.slice(skipped.length - 1)] }
    })
    .filter(({ points }) => points.length > 1)
}
export const visitedBy = ({ stops }: Track, at: number) => stops.filter(({ from }) => from <= at)

/** A round of rooms, each one some way from the last, back to where it began. */
export function roundOf(stats: CampusStats, id: string, storeys: readonly Storey[], count: number): Track | undefined {
  const rooms = stats.rooms.filter(({ storey }) => storeys.includes(storey))
  const order = [...rooms].sort((a, b) => chance(id, a.storey, a.key) - chance(id, b.storey, b.key))
  const profile: StatProfile = 'walk'
  const start = order.find((room) => stats.nearest(room, 'exit', profile, 1)?.length)
  if (!start) return undefined
  const walks: { walk: StatWalk; to: StatPlace; stay: number }[] = []
  let from = start
  for (const to of order) {
    if (walks.length >= count) break
    if (to === start) continue
    const walk = stats.walk(from, to, profile)
    if (!walk?.line.length || walk.metres < 15) continue
    walks.push({ walk, to, stay: 15 + Math.round(45 * chance(id, 'stay', to.key)) })
    from = to
  }
  const home = stats.walk(from, start, profile)
  if (home?.line.length) walks.push({ walk: home, to: start, stay: 30 })
  return walks.length ? trackOf(start, walks) : undefined
}

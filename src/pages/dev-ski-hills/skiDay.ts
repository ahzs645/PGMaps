/**
 * A recorded day on the hill (`docs/ski-hills.md`, A day replayed): which lifts were taken and which runs skied, read out
 * of a GPS track by where it goes. The track is read in the browser and kept nowhere. DOM-free.
 */
import { activityStats, samplesFromFixes, type ActivitySample, type ActivityStats } from '@/lib/activity/trackStats'
import { ACTIVITY_LIMITS } from '@/lib/activity/activities'
import { haversineKm } from '@/lib/geo'
import type { GroundPoint } from '@/lib/geo/terrainFraming'
import type { SkiHill } from './skiHill'

export interface DayLeg {
  kind: 'lift' | 'run'
  /** The lift or run in the hill's file. */
  id: string
  /** Milliseconds since 1970. */
  from: number
  to: number
}

export interface DayPoint {
  t: number
  at: [number, number]
}

export interface SkiDay {
  points: DayPoint[]
  legs: DayLeg[]
  stats: ActivityStats
}

/** A fix this near a lift or run may be on it: GPS under trees is off by up to about this much, and runs are wide. */
const LIFT_REACH_M = 40
const RUN_REACH_M = 45
/** A lift counts once this share of it has been ridden, boarded no further up it than `BOARD_BY`. */
const LIFT_SHARE = 0.6
const BOARD_BY = 0.35
/** Ropes run at up to about 6 or 7 m/s: anyone going along one faster is skiing beside it. */
const FASTEST_LIFT_MPS = 7.5
/** A run counts from this many metres on it, or this share of a short one. */
const RUN_LEAST_M = 150
const RUN_SHARE = 0.4
/** Drawn and matched points: enough for a day at one every few seconds. */
const MOST_POINTS = 4000
const NEAR_HILL_KM = 5

/** Drops fixes no skier could have reached in the time. */
function steady(samples: readonly ActivitySample[]): ActivitySample[] {
  const kept: ActivitySample[] = []
  let missed = 0
  for (const next of samples) {
    const last = kept[kept.length - 1]
    if (last && missed < 3) {
      const speed = (haversineKm(last.lat, last.lon, next.lat, next.lon) * 1000) / ((next.t - last.t) / 1000)
      if (speed > ACTIVITY_LIMITS['ski-tour'].maxPlausibleSpeed) {
        missed++
        continue
      }
    }
    missed = 0
    kept.push(next)
  }
  return kept
}

/** How far a point is from a line, in metres, and how far along the line, as a share of it. */
function lineReader(line: readonly GroundPoint[], east: number, north: number) {
  const xy = line.map(([lng, lat]) => [lng * east, lat * north] as const)
  const at = [0]
  for (let i = 1; i < xy.length; i++) at.push(at[i - 1] + Math.hypot(xy[i][0] - xy[i - 1][0], xy[i][1] - xy[i - 1][1]))
  const whole = at[at.length - 1] || 1
  const xs = xy.map(([x]) => x)
  const ys = xy.map(([, y]) => y)
  const box = [Math.min(...xs), Math.min(...ys), Math.max(...xs), Math.max(...ys)]
  return (x: number, y: number, reach: number): { off: number; share: number } | null => {
    if (x < box[0] - reach || y < box[1] - reach || x > box[2] + reach || y > box[3] + reach) return null
    let best: { off: number; share: number } | null = null
    for (let i = 1; i < xy.length; i++) {
      const [ax, ay] = xy[i - 1]
      const [dx, dy] = [xy[i][0] - ax, xy[i][1] - ay]
      const t = Math.max(0, Math.min(1, ((x - ax) * dx + (y - ay) * dy) / (dx * dx + dy * dy || 1)))
      const off = Math.hypot(ax + dx * t - x, ay + dy * t - y)
      if (off <= reach && (!best || off < best.off))
        best = { off, share: (at[i - 1] + (at[i] - at[i - 1]) * t) / whole }
    }
    return best
  }
}

type Span = { id: string; from: number; to: number; off: number }

/** Every time the track goes up a lift: along its line, from near the bottom to near the top. */
function liftRides(id: string, seen: ReadonlyArray<{ off: number; share: number } | null>): Span[] {
  const rides: Span[] = []
  let i = 0
  while (i < seen.length) {
    const first = seen[i]
    if (!first || first.share > BOARD_BY) {
      i++
      continue
    }
    let start = i
    let low = first.share
    let top = i
    let high = first.share
    let off = 0
    let count = 0
    let lost = 0
    let j = i
    for (; j < seen.length && lost < 4; j++) {
      const now = seen[j]
      if (!now) {
        lost++
        continue
      }
      lost = 0
      if (now.share < high - 0.12) break
      off += now.off
      count++
      if (now.share <= low && high - low < 0.05) {
        // Still waiting at the bottom: the ride starts from the last fix there.
        start = top = j
        low = high = now.share
      } else if (now.share > high) {
        high = now.share
        top = j
      }
    }
    if (high - low >= LIFT_SHARE) {
      rides.push({ id, from: start, to: top, off: off / count })
      i = top + 1
    } else i = Math.max(j, i + 1)
  }
  return rides
}

/** The lifts and runs of a day, in order. */
export function dayLegs(points: readonly DayPoint[], hill: SkiHill): DayLeg[] {
  const north = 111_195
  const east = north * Math.cos((hill.boundary[0][1] * Math.PI) / 180)
  const xy = points.map(({ at: [lng, lat] }) => [lng * east, lat * north] as const)

  const rides: Span[] = []
  const found = hill.lifts.flatMap((lift) => {
    const read = lineReader(lift.line, east, north)
    return liftRides(
      lift.id,
      xy.map(([x, y]) => read(x, y, LIFT_REACH_M)),
    ).filter(({ from, to }) => {
      const metres = Math.hypot(xy[to][0] - xy[from][0], xy[to][1] - xy[from][1])
      return metres / ((points[to].t - points[from].t) / 1000) <= FASTEST_LIFT_MPS
    })
  })
  // Two lifts side by side are both followed: the nearer one is the one ridden.
  for (const ride of found.sort((a, b) => a.off - b.off))
    if (!rides.some((other) => ride.from < other.to && other.from < ride.to)) rides.push(ride)
  rides.sort((a, b) => a.from - b.from)

  const runs = hill.runs.flatMap((run) =>
    run.parts.map(({ line }) => ({ id: run.id, read: lineReader(line, east, north) })),
  )
  const lengths = new Map(hill.runs.map((run) => [run.id, run.lengthM]))
  const step = (i: number) => Math.hypot(xy[i][0] - xy[i - 1][0], xy[i][1] - xy[i - 1][1])
  /** The runs between two rides: each stretch on one run, scraps dropped and what is left of a run joined again. */
  const skied = (from: number, to: number): DayLeg[] => {
    const on: Array<{ id: string; from: number; to: number; metres: number }> = []
    for (let i = from; i < to; i++) {
      let id: string | null = null
      let off = RUN_REACH_M
      // The run it was on is kept while it is nearly as close: beside a junction the nearest flickers.
      const last = on[on.length - 1]
      for (const run of runs) {
        const now = run.read(xy[i][0], xy[i][1], RUN_REACH_M)
        if (!now) continue
        const away = now.off - (last?.id === run.id && last.to === i - 1 ? 12 : 0)
        if (away < off) [id, off] = [run.id, away]
      }
      if (id === null) continue
      if (last?.id === id && last.to === i - 1) {
        last.to = i
        last.metres += step(i)
      } else on.push({ id, from: i, to: i, metres: 0 })
    }
    const joined: typeof on = []
    for (const next of on) {
      if (next.metres < Math.min(RUN_LEAST_M, RUN_SHARE * (lengths.get(next.id) ?? 0))) continue
      const last = joined[joined.length - 1]
      if (last?.id === next.id) {
        last.to = next.to
        last.metres += next.metres
      } else joined.push({ ...next })
    }
    return joined.map((leg) => ({ kind: 'run', id: leg.id, from: points[leg.from].t, to: points[leg.to].t }))
  }

  const legs: DayLeg[] = []
  let at = 0
  for (const ride of rides) {
    legs.push(...skied(at, ride.from))
    legs.push({ kind: 'lift', id: ride.id, from: points[ride.from].t, to: points[ride.to].t })
    at = ride.to
  }
  return [...legs, ...skied(at, points.length)]
}

/** Reads a day out of a track's fixes. Throws, in words for the reader, for a track that is not a day on this hill. */
export function readSkiDay(
  points: Parameters<typeof samplesFromFixes>[0],
  fixes: NonNullable<Parameters<typeof samplesFromFixes>[1]>,
  hill: SkiHill,
  name: string,
): SkiDay {
  const read = samplesFromFixes(points, fixes)
  if (!read) throw Error('This track has no times, so it cannot be replayed.')
  const samples = steady(read.samples)
  const near = samples.some(({ lon, lat }) =>
    hill.boundary.some(([lng, at], i) => i % 8 === 0 && haversineKm(lat, lon, at, lng) < NEAR_HILL_KM),
  )
  if (!near) throw Error(`This track is not at ${name}. Choose its hill first.`)
  const every = Math.max(1, samples.length / MOST_POINTS)
  const kept: DayPoint[] = []
  for (let i = 0; i < samples.length; i += every) {
    const { t, lon, lat } = samples[Math.floor(i)]
    kept.push({ t, at: [lon, lat] })
  }
  return {
    points: kept,
    legs: dayLegs(kept, hill),
    stats: activityStats(samples, read.spans, { activity: 'ski-tour', seriesCount: 0 }),
  }
}

/** Where the day is at a moment. `points` must not be empty. */
export function dayAt(points: readonly DayPoint[], t: number): [number, number] {
  let low = 0
  let high = points.length - 1
  while (high - low > 1) {
    const middle = (low + high) >> 1
    if (points[middle].t <= t) low = middle
    else high = middle
  }
  const [a, b] = [points[low], points[high]]
  const share = b.t > a.t ? Math.min(1, Math.max(0, (t - a.t) / (b.t - a.t))) : 0
  return [a.at[0] + (b.at[0] - a.at[0]) * share, a.at[1] + (b.at[1] - a.at[1]) * share]
}

/** Past this many metres between two points the track is broken, not joined by a straight line across the hill. */
const BREAK_KM = 0.25

/**
 * The track as lines, broken where it was lost. `shown` is where each point is drawn when that is not where it is, as on
 * the painted trail map, and null where it is nowhere on it.
 */
export function dayTrack(
  points: readonly DayPoint[],
  shown: readonly (DayPoint | null)[] = points,
): GeoJSON.FeatureCollection {
  const lines: [number, number][][] = [[]]
  let last: DayPoint | null = null
  points.forEach((point, i) => {
    const drawn = shown[i]
    const lost = !drawn || (last && haversineKm(last.at[1], last.at[0], point.at[1], point.at[0]) > BREAK_KM)
    if (lost && lines[lines.length - 1].length) lines.push([])
    if (drawn) lines[lines.length - 1].push(drawn.at)
    last = point
  })
  return {
    type: 'FeatureCollection',
    features: lines
      .filter((line) => line.length > 1)
      .map((coordinates) => ({ type: 'Feature', properties: {}, geometry: { type: 'LineString', coordinates } })),
  }
}

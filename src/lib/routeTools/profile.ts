/**
 * A route's elevation profile and travel time: distance, gain and loss, lowest and highest point,
 * stretches by grade, and the Munter time through the toolkit's `profileTravelTime`.
 *
 * Gain and loss are counted with a hysteresis of `ELEVATION_HYSTERESIS_METRES` (3 m): a change is
 * counted once the ground has moved more than 3 m from the last height counted. That is the
 * toolkit's own default for `profileTravelTime`, about the vertical noise of a 30 m DEM between
 * neighbouring samples, so the gain a chart shows is the gain the time was worked out from, and the
 * ski page's numbers stay the same when it moves to this module. Smaller lets noise inflate a flat
 * route's climb; larger starts to swallow real rolling ground (a 4 m rise every 100 m).
 *
 * DOM-free and Hermes-safe (`docs/route-tools.md`).
 */
import {
  MUNTER_RATES,
  profileTravelTime,
  type ProfileTravelOptions,
  type ProfileTravelTime,
  type TravelActivity,
} from '@pgmaps/geo-toolkit/calculations/travel-time'
import type { SampledLine } from './elevation'
import type { LngLat } from './geometry'

export const ELEVATION_HYSTERESIS_METRES = 3

/** Grade classes, by rise over run. The breaks are the usual trail-signage ones: 5 % and 15 %. */
export type GradeClass = 'steep-down' | 'down' | 'level' | 'up' | 'steep-up'
export const GRADE_BREAKS = { gentle: 0.05, steep: 0.15 } as const
export const GRADE_CLASS_LABELS: Record<GradeClass, string> = {
  'steep-down': 'Steep descent',
  down: 'Descent',
  level: 'Level',
  up: 'Climb',
  'steep-up': 'Steep climb',
}

export function gradeClass(grade: number): GradeClass {
  const { gentle, steep } = GRADE_BREAKS
  if (grade <= -steep) return 'steep-down'
  if (grade <= -gentle) return 'down'
  if (grade < gentle) return 'level'
  if (grade < steep) return 'up'
  return 'steep-up'
}

export interface GradeSegment {
  fromMetres: number
  toMetres: number
  /** Rise over run across the stretch (0.1 = 10 %). */
  grade: number
  gradeClass: GradeClass
}

export interface RouteProfile {
  points: LngLat[]
  distances: number[]
  /** NaN where the source had no height. */
  elevations: number[]
  lengthMetres: number
  gainMetres: number
  lossMetres: number
  /** NaN when no sample had a height. */
  minMetres: number
  maxMetres: number
  /** Samples without a height. */
  missing: number
  hysteresisMetres: number
  /** Consecutive stretches of one grade class, classed over a 150 m window (`gradeSegments`). */
  segments: GradeSegment[]
  /** The steepest grade over any 150 m window, either way, as a positive share. */
  steepestGrade: number
  credit: string
  creditUrl?: string
}

/**
 * Gain and loss with a hysteresis, from heights at the given distances. Points without a height are
 * skipped. The toolkit's own counting (`profileTravelTime`), so time and gain always agree.
 */
export function elevationChange(
  distances: readonly number[],
  elevations: readonly number[],
  hysteresisMetres = ELEVATION_HYSTERESIS_METRES,
): { gainMetres: number; lossMetres: number } {
  const { ascentMeters, descentMeters } = profileTravelTime(
    distances.map((distanceMeters, i) => ({ distanceMeters, elevationMeters: elevations[i] })),
    'hike',
    { elevationNoiseMeters: hysteresisMetres },
  )
  return { gainMetres: ascentMeters, lossMetres: descentMeters }
}

/** Height at a distance, straight between the known heights around it (clamped to the ends). */
function heightAlong(known: ReadonlyArray<{ d: number; z: number }>, at: number): number {
  if (at <= known[0].d) return known[0].z
  const last = known[known.length - 1]
  if (at >= last.d) return last.z
  let lo = 0
  let hi = known.length - 1
  while (hi - lo > 1) {
    const mid = (lo + hi) >>> 1
    if (known[mid].d <= at) lo = mid
    else hi = mid
  }
  const a = known[lo]
  const b = known[hi]
  return a.z + ((b.z - a.z) * (at - a.d)) / (b.d - a.d || 1)
}

/** A stretch of a line whose grade is all of one class, by whatever classes the caller reads grades in. */
export interface GradeStretch<C> {
  fromMetres: number
  toMetres: number
  /** Rise over run across the whole stretch, signed: positive climbs. */
  grade: number
  gradeClass: C
}

/**
 * The line cut into consecutive stretches of one class. Each piece between two heights is classed by its
 * grade over a window centred on it, so one noisy height does not make a cliff: 150 m for a walk, and
 * about 1 km for a road whose heights come from a coarse terrain model. `classify` takes a signed grade.
 */
export function gradeStretches<C>(
  distances: readonly number[],
  elevations: readonly number[],
  windowMetres: number,
  classify: (grade: number, middleMetres: number) => C,
): { segments: GradeStretch<C>[]; steepestGrade: number } {
  const known = distances
    .map((d, i) => ({ d, z: elevations[i] }))
    .filter((p) => Number.isFinite(p.d) && Number.isFinite(p.z))
  if (known.length < 2) return { segments: [], steepestGrade: 0 }
  const total = known[known.length - 1].d - known[0].d
  const window = Math.max(1, Math.min(windowMetres, total))
  const windowGrade = (middle: number) => {
    const from = Math.max(known[0].d, Math.min(middle - window / 2, known[known.length - 1].d - window))
    return (heightAlong(known, from + window) - heightAlong(known, from)) / window
  }
  const segments: GradeStretch<C>[] = []
  let steepestGrade = 0
  for (let i = 1; i < known.length; i++) {
    const from = known[i - 1].d
    const to = known[i].d
    if (to <= from) continue
    const grade = windowGrade((from + to) / 2)
    steepestGrade = Math.max(steepestGrade, Math.abs(grade))
    const kind = classify(grade, (from + to) / 2)
    const last = segments[segments.length - 1]
    if (last && last.gradeClass === kind) last.toMetres = to
    else segments.push({ fromMetres: from, toMetres: to, grade: 0, gradeClass: kind })
  }
  for (const segment of segments) {
    const run = segment.toMetres - segment.fromMetres
    segment.grade = run > 0 ? (heightAlong(known, segment.toMetres) - heightAlong(known, segment.fromMetres)) / run : 0
  }
  return { segments, steepestGrade }
}

/**
 * Stretches of one grade class, and the steepest grade, each measured over `windowMetres` (150 m by
 * default): a sample interval is classed by the grade across the window centred on it, so a 30 m
 * wobble neither starts a stretch of its own nor hides inside a long level one. Runs of one class
 * become a stretch, whose grade is its own rise over its own run. Missing heights are left out.
 */
export function gradeSegments(
  distances: readonly number[],
  elevations: readonly number[],
  windowMetres = 150,
): { segments: GradeSegment[]; steepestGrade: number } {
  return gradeStretches(distances, elevations, windowMetres, gradeClass)
}

/** A profile from heights sampled along a line (`sampleLineElevation`). */
export function buildProfile(
  sampled: SampledLine,
  options: { hysteresisMetres?: number; gradeWindowMetres?: number } = {},
): RouteProfile {
  const hysteresisMetres = options.hysteresisMetres ?? ELEVATION_HYSTERESIS_METRES
  const { points, distances, elevations } = sampled
  let minMetres = Infinity
  let maxMetres = -Infinity
  let missing = 0
  for (const z of elevations) {
    if (!Number.isFinite(z)) {
      missing++
      continue
    }
    minMetres = Math.min(minMetres, z)
    maxMetres = Math.max(maxMetres, z)
  }
  const { gainMetres, lossMetres } = elevationChange(distances, elevations, hysteresisMetres)
  const { segments, steepestGrade } = gradeSegments(distances, elevations, options.gradeWindowMetres)
  return {
    points,
    distances,
    elevations,
    lengthMetres: distances[distances.length - 1] ?? 0,
    gainMetres,
    lossMetres,
    minMetres: Number.isFinite(minMetres) ? minMetres : Number.NaN,
    maxMetres: Number.isFinite(maxMetres) ? maxMetres : Number.NaN,
    missing,
    hysteresisMetres,
    segments,
    steepestGrade,
    credit: sampled.credit,
    ...(sampled.creditUrl ? { creditUrl: sampled.creditUrl } : {}),
  }
}

/**
 * `count + 1` heights at equal steps along the profile, as `TrailProfile` draws them. A sample
 * without a height takes its neighbours' line; null when fewer than two samples have one.
 */
export function evenElevations(profile: Pick<RouteProfile, 'distances' | 'elevations'>, count = 80): number[] | null {
  const known = profile.distances
    .map((d, i) => ({ d, z: profile.elevations[i] }))
    .filter((p) => Number.isFinite(p.z) && Number.isFinite(p.d))
  if (known.length < 2) return null
  const total = profile.distances[profile.distances.length - 1]
  let next = 1
  return Array.from({ length: count + 1 }, (_, i) => {
    const at = (total * i) / count
    while (next < known.length - 1 && known[next].d < at) next++
    const a = known[next - 1]
    const b = known[next]
    const span = b.d - a.d
    const share = span > 0 ? Math.min(1, Math.max(0, (at - a.d) / span)) : 1
    return a.z + (b.z - a.z) * share
  })
}

/**
 * Heights with every gap filled: straight across a gap between two known heights, level from the
 * nearest known height at either end, and 0 everywhere when none is known (time from distance alone).
 */
export function filledElevations(distances: readonly number[], elevations: readonly number[]): number[] {
  const known: number[] = []
  elevations.forEach((z, i) => {
    if (Number.isFinite(z)) known.push(i)
  })
  if (!known.length) return elevations.map(() => 0)
  return elevations.map((z, i) => {
    if (Number.isFinite(z)) return z
    let k = 0
    while (k < known.length && known[k] < i) k++
    if (k === 0) return elevations[known[0]]
    if (k === known.length) return elevations[known[known.length - 1]]
    const a = known[k - 1]
    const b = known[k]
    const span = distances[b] - distances[a]
    const t = span > 0 ? (distances[i] - distances[a]) / span : 0
    return elevations[a] + (elevations[b] - elevations[a]) * t
  })
}

// --- Travel time -----------------------------------------------------------------------------

/**
 * How a route is travelled. The toolkit's Munter table has no bicycle rate, so there is no bike:
 * a rate for one would be invented here, and the method is the toolkit's to extend.
 */
export type RouteActivity = 'hike' | 'ski-tour' | 'snowshoe'
export const ROUTE_ACTIVITIES: ReadonlyArray<{ id: RouteActivity; label: string; description: string }> = [
  { id: 'hike', label: 'Hike', description: `On foot, ${MUNTER_RATES.hike} Munter units an hour` },
  {
    id: 'ski-tour',
    label: 'Ski tour',
    description: `Skinning up and across at ${MUNTER_RATES['ski-tour']}, skiing down at ${MUNTER_RATES['ski-descent']}`,
  },
  { id: 'snowshoe', label: 'Snowshoe', description: `The on-foot rate, ${MUNTER_RATES.snowshoe} units an hour` },
]

/** Steeper down than this (rise over run) is skied on a ski tour; level ground and climbs are skinned. */
export const TOURING_DESCENT_GRADIENT = -0.05

/** The toolkit activity for a stretch of a ski tour, by its gradient. */
export const touringActivity = (gradient: number): TravelActivity =>
  gradient < TOURING_DESCENT_GRADIENT ? 'ski-descent' : 'ski-tour'

/**
 * A personal pace, in the toolkit's own terms: one Munter rate (units an hour) for everything, or
 * rates by toolkit activity replacing those in `MUNTER_RATES` (for example a measured
 * `{ hike: 4.6, 'ski-descent': 8 }` from `calibrateMunterRate`).
 */
export type PersonalRates = ProfileTravelOptions['rate']

export interface RouteTravelTime extends ProfileTravelTime {
  activity: RouteActivity
  /** True when a personal rate replaced the table. */
  personal: boolean
}

/**
 * Hours to travel the profile by the Munter method, with the same hysteresis as its gain and loss.
 * An estimate without breaks, route finding or conditions.
 */
export function routeTravelTime(
  profile: Pick<RouteProfile, 'distances' | 'elevations' | 'hysteresisMetres'>,
  activity: RouteActivity,
  options: { rate?: PersonalRates } = {},
): RouteTravelTime {
  // A gap in the heights still has length: fill it so the whole distance is counted.
  const filled = filledElevations(profile.distances, profile.elevations)
  const points = profile.distances.map((distanceMeters, i) => ({ distanceMeters, elevationMeters: filled[i] }))
  const estimate = profileTravelTime(points, activity === 'ski-tour' ? touringActivity : activity, {
    rate: options.rate,
    elevationNoiseMeters: profile.hysteresisMetres,
  })
  return { ...estimate, activity, personal: options.rate != null }
}

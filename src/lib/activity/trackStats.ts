/**
 * The statistics of a recorded or imported GPS track: distance, elapsed and moving time, speed and pace,
 * climbing and descent, splits and the series a graph draws. Field shows them while it records and after;
 * the web shows the same numbers for an imported GPX. Every threshold and the reason for it is in
 * `docs/activity-recording.md`.
 *
 * The rules, in the order they run:
 *  - A paused recording is several legs (`spans`), as `trackSummary` keeps them: no distance, climb or time
 *    is counted across a pause the person made.
 *  - A fix reached faster than the activity's plausible speed is a GPS jump and is dropped.
 *  - Standing still is a stay point (Li et al. 2008): fixes that stay within a radius of the first for at
 *    least a minimum time. GPS wanders a few metres while a phone lies still; that wander is not distance.
 *  - A pause is any run of standing still, crawling slower than the activity's moving speed, waiting for the
 *    first fix or waiting after the last, at least `minPauseS` long. Moving time is elapsed time less pauses.
 *  - Climbing and descent come from DEM elevations when the caller supplies them, then from a phone's barometer
 *    set to sea level by its GPS (`barometer.ts`), otherwise from GPS altitude
 *    with altitudes worse than `maxVerticalAccuracyM` dropped, a running median of five, and a hysteresis
 *    larger than GPS altitude noise. There is no unfiltered GPS climb anywhere in the result.
 *
 * Pure: no DOM, React Native or network access; Hermes-safe.
 */
import { haversineKm } from '../geo'
import { ACTIVITY_LIMITS, type RecordingActivity } from './activities'

/** One GPS fix. Field's journal rows and a GPX point both fit. */
export interface ActivitySample {
  /** Milliseconds since 1970. */
  t: number
  lon: number
  lat: number
  /** Horizontal accuracy radius, metres. */
  accuracy?: number | null
  /** Metres above sea level from the receiver. */
  altitude?: number | null
  /** Vertical accuracy, metres (Core Location's `verticalAccuracy`, Android's `verticalAccuracyMeters`). */
  altitudeAccuracy?: number | null
  /** The receiver's own (Doppler) speed, metres a second; negative or missing when it has none. */
  speed?: number | null
}

/** A stretch the person was recording; `ended` is null while it still records. */
export interface ActivitySpan {
  started: number
  ended: number | null
}

export type DistanceUnits = 'metric' | 'imperial'
export const METRES_PER_MILE = 1609.344

export interface ActivityStatsOptions {
  activity?: RecordingActivity
  /** The time an open span runs to; the last fix's time when left out. */
  now?: number
  /** Splits are a kilometre or a mile. */
  units?: DistanceUnits
  /** Stay radius, metres; widened to a fix's reported accuracy, up to twice this. */
  stayRadiusM?: number
  /** Seconds the fixes must stay within the radius to count as standing still. */
  stayMinS?: number
  /** A run of not moving shorter than this is a hesitation and stays in moving time. */
  minPauseS?: number
  /**
   * Seconds without a fix after which a recording that is still running counts as stopped. A phone sends a
   * fix only after it moves the policy's distance, so a still phone falls silent rather than reporting zero.
   */
  liveGapS?: number
  /** GPS altitudes with a worse reported vertical accuracy are not used. */
  maxVerticalAccuracyM?: number
  /** Hysteresis for GPS altitude, metres. */
  gpsElevationNoiseM?: number
  /** Hysteresis for DEM elevations, metres (the toolkit's `profileTravelTime` default). */
  demElevationNoiseM?: number
  /** The samples' altitudes are a barometer's (`barometricSamples`), not the GPS's own. */
  barometric?: boolean
  /** Hysteresis for barometric altitude, metres. */
  barometerNoiseM?: number
  /** DEM elevations aligned with `samples` (same length, null where there is none). */
  demElevations?: readonly (number | null | undefined)[]
  /** Seconds a speed is averaged over. */
  speedWindowS?: number
  /** How many values each graph series holds. */
  seriesCount?: number
}

export const ACTIVITY_STATS_DEFAULTS = Object.freeze({
  stayRadiusM: 15,
  stayMinS: 60,
  minPauseS: 30,
  liveGapS: 30,
  maxVerticalAccuracyM: 20,
  gpsElevationNoiseM: 10,
  demElevationNoiseM: 3,
  barometerNoiseM: 2,
  speedWindowS: 30,
  seriesCount: 120,
})

export interface ActivityPause {
  start: number
  end: number
}

export interface ActivitySplit {
  /** 1 for the first kilometre or mile. */
  index: number
  distanceM: number
  movingMs: number
  ascentM: number
  descentM: number
  /** Seconds a kilometre or mile; null when the split took no moving time. */
  pace: number | null
  /** The last split, shorter than a whole unit. */
  partial: boolean
}

export type ElevationSource = 'gps' | 'barometer' | 'dem'

export interface ActivityElevation {
  source: ElevationSource | null
  ascentM: number
  descentM: number
  /** The hysteresis used, metres. */
  noiseM: number
  /** GPS altitudes left out for a poor vertical accuracy. */
  dropped: number
  minM: number | null
  maxM: number | null
}

export type GradeClass = 'uphill' | 'flat' | 'downhill'

/** Moving time, distance and elevation change on stretches of one grade class. */
export interface GradeTotals {
  movingMs: number
  distanceM: number
  ascentM: number
  descentM: number
}

/** A stretch steeper than this (rise over run) is uphill or downhill; flatter is flat. */
export const GRADE_CLASS_LIMIT = 0.05
/** Stretches are about this long, or this long in moving time, before their grade is read. */
const GRADE_STRETCH_M = 200
const GRADE_STRETCH_MS = 5 * 60_000

export interface ActivityStats {
  activity: RecordingActivity
  units: DistanceUnits
  /** Time inside the recording spans. */
  elapsedMs: number
  /** Elapsed time less pauses. */
  movingMs: number
  /** Metres travelled, standing-still wander and pause gaps left out. */
  distanceM: number
  /** Metres a second over moving time; null before any moving time. */
  averageSpeed: number | null
  maxSpeed: number | null
  /** Now, while recording; null when stopped, paused or with no fresh fix. */
  currentSpeed: number | null
  /** Seconds a kilometre or mile; null below the moving speed. */
  averagePace: number | null
  currentPace: number | null
  elevation: ActivityElevation
  pauses: ActivityPause[]
  /** The recording is running and the person has not moved for `minPauseS` (auto-pause shows this). */
  paused: boolean
  /** Fixes dropped as GPS jumps. */
  rejected: number
  /** Fixes used. */
  fixes: number
  splits: ActivitySplit[]
  /**
   * Moving time, distance and elevation change on uphill, flat and downhill stretches (grade read over
   * about 200 m), for a personal Munter rate (`munterProfiles.ts`). Null without elevations.
   */
  grades: Record<GradeClass, GradeTotals> | null
  series: {
    /** Elevation at equal steps of distance from 0 to `distanceM`; empty without elevations. */
    elevation: number[]
    /** Metres a second at equal steps of elapsed time from 0 to `elapsedMs`; 0 while paused. */
    speed: number[]
  }
}

type Kept = { sample: ActivitySample; index: number }
type Segment = {
  leg: number
  from: number
  to: number
  metres: number
  ms: number
  stay: boolean
  slow: boolean
  paused: boolean
}

const finite = (v: unknown): v is number => typeof v === 'number' && Number.isFinite(v)
const metresBetween = (a: ActivitySample, b: ActivitySample) => haversineKm(a.lat, a.lon, b.lat, b.lon) * 1000

/**
 * Drops GPS jumps: a fix reached at an implausible speed, or a spike (a fix far out that the next fix comes
 * straight back from: both legs over `SPIKE_MIN_M` and over five times the gap it bridges). After three
 * dropped in a row the fourth is taken: the phone moved.
 */
function rejectJumps(leg: Kept[], maxSpeed: number) {
  const kept: Kept[] = []
  let dropped = 0
  let run = 0
  for (let i = 0; i < leg.length; i++) {
    const next = leg[i]
    const last = kept.at(-1)
    if (last) {
      const seconds = (next.sample.t - last.sample.t) / 1000
      if (seconds <= 0) continue
      const out = metresBetween(last.sample, next.sample)
      const after = leg[i + 1]?.sample
      const back = after ? metresBetween(next.sample, after) : 0
      const gap = after ? metresBetween(last.sample, after) : Infinity
      const spike = out > SPIKE_MIN_M && back > SPIKE_MIN_M && out > 5 * gap && back > 5 * gap
      if ((out / seconds > maxSpeed || spike) && run < 3) {
        dropped++
        run++
        continue
      }
    }
    run = 0
    kept.push(next)
  }
  return { kept, dropped }
}
const SPIKE_MIN_M = 50

/** Stay points (Li et al. 2008): `[first, last]` index pairs within the leg. */
function stays(leg: Kept[], radius: number, minMs: number): [number, number][] {
  const found: [number, number][] = []
  let i = 0
  while (i < leg.length) {
    const anchor = leg[i].sample
    const reach = Math.min(2 * radius, Math.max(radius, finite(anchor.accuracy) ? anchor.accuracy : 0))
    let j = i + 1
    while (j < leg.length && metresBetween(anchor, leg[j].sample) <= reach) j++
    if (j - 1 > i && leg[j - 1].sample.t - anchor.t >= minMs) {
      found.push([i, j - 1])
      i = j
    } else i++
  }
  return found
}

function median(values: readonly number[]) {
  const sorted = [...values].sort((a, b) => a - b)
  const mid = sorted.length >> 1
  return sorted.length % 2 ? sorted[mid] : (sorted[mid - 1] + sorted[mid]) / 2
}

/** A running median of `width` values (Tukey's smoother): one spike moves nothing. */
export function runningMedian(values: readonly number[], width = 5): number[] {
  const half = Math.floor(width / 2)
  return values.map((_, i) => median(values.slice(Math.max(0, i - half), Math.min(values.length, i + half + 1))))
}

/**
 * Climbing and descent along `values` counted with a hysteresis: a change counts once it moves more than
 * `noise` from the last counted value, as the toolkit's `profileTravelTime` counts a DEM profile. Returns the
 * totals and the climb (positive) or descent (negative) counted at each index.
 */
export function hysteresisClimb(values: readonly number[], noise: number) {
  let ascentM = 0
  let descentM = 0
  const steps = new Array<number>(values.length).fill(0)
  let reference = values[0]
  for (let i = 1; i < values.length; i++) {
    const change = values[i] - reference
    if (change > noise) {
      ascentM += change
      steps[i] = change
      reference = values[i]
    } else if (change < -noise) {
      descentM -= change
      steps[i] = change
      reference = values[i]
    }
  }
  return { ascentM, descentM, steps }
}

/** `values` (at increasing `positions`) read at `count` equal steps from the first position to `span`. */
export function resampleEven(positions: readonly number[], values: readonly number[], count: number, span: number) {
  if (!values.length || count < 2) return []
  const out: number[] = []
  let j = 0
  for (let k = 0; k < count; k++) {
    const at = (span * k) / (count - 1)
    while (j < positions.length - 2 && positions[j + 1] < at) j++
    const a = positions[j]
    const b = positions[Math.min(j + 1, positions.length - 1)]
    const f = b > a ? Math.min(1, Math.max(0, (at - a) / (b - a))) : 0
    out.push(values[j] + (values[Math.min(j + 1, values.length - 1)] - values[j]) * f)
  }
  return out
}

/** Statistics of a track recorded in `spans`; see the file's comment for the rules. */
export function activityStats(
  samples: readonly ActivitySample[],
  spans: readonly ActivitySpan[],
  options: ActivityStatsOptions = {},
): ActivityStats {
  const o = { ...ACTIVITY_STATS_DEFAULTS, ...definedOnly(options) }
  const activity = options.activity ?? 'other'
  const limits = ACTIVITY_LIMITS[activity]
  const units = options.units ?? 'metric'
  const unitM = units === 'imperial' ? METRES_PER_MILE : 1000
  const lastT = samples.length ? samples[samples.length - 1].t : 0
  const now = finite(options.now) ? options.now : lastT

  // Legs: the fixes inside each span, in time order, jumps dropped.
  const legs: Kept[][] = []
  let rejected = 0
  let next = 0
  let elapsedMs = 0
  const spanEnds: number[] = []
  for (const span of spans) {
    const end = Math.max(span.started, span.ended ?? now)
    spanEnds.push(end)
    elapsedMs += end - span.started
    const raw: Kept[] = []
    while (next < samples.length && samples[next].t <= end) {
      const sample = samples[next]
      if (sample.t >= span.started && finite(sample.t) && finite(sample.lon) && finite(sample.lat))
        raw.push({ sample, index: next })
      next++
    }
    const { kept, dropped } = rejectJumps(raw, limits.maxPlausibleSpeed)
    rejected += dropped
    legs.push(kept)
  }

  // Segments between consecutive fixes, marked standing still (in a stay) or slow.
  const segments: Segment[] = []
  const stayStart = new Set<number>()
  const inStay = new Set<number>()
  legs.forEach((leg, l) => {
    const marks = new Array<boolean>(leg.length).fill(false)
    for (const [a, b] of stays(leg, o.stayRadiusM, o.stayMinS * 1000)) {
      stayStart.add(leg[a].index)
      for (let i = a; i <= b; i++) {
        marks[i] = i > a
        if (i > a) inStay.add(leg[i].index)
      }
    }
    for (let i = 1; i < leg.length; i++) {
      const a = leg[i - 1].sample
      const b = leg[i].sample
      const metres = metresBetween(a, b)
      const ms = b.t - a.t
      segments.push({
        leg: l,
        from: i - 1,
        to: i,
        metres,
        ms,
        stay: marks[i],
        slow: metres / (ms / 1000) < limits.minMovingSpeed,
        paused: false,
      })
    }
  })

  // Pauses: merged runs of not moving, kept when at least minPauseS long.
  const pauses: ActivityPause[] = []
  let paused = false
  let s = 0
  spans.forEach((span, l) => {
    const leg = legs[l]
    const end = spanEnds[l]
    const open = span.ended == null
    let run: { start: number; end: number; members: Segment[] } | null = null
    const close = () => {
      if (run && run.end - run.start >= o.minPauseS * 1000) {
        pauses.push({ start: run.start, end: run.end })
        for (const segment of run.members) segment.paused = true
      }
      run = null
    }
    const extend = (start: number, stop: number, member?: Segment) => {
      if (!run || run.end < start) {
        close()
        run = { start, end: stop, members: [] }
      } else run.end = Math.max(run.end, stop)
      if (member) run.members.push(member)
    }
    if (!leg.length) {
      if (end > span.started) extend(span.started, end)
      if (open && end - span.started >= o.minPauseS * 1000) paused = true
      close()
      return
    }
    if (leg[0].sample.t > span.started) extend(span.started, leg[0].sample.t)
    while (s < segments.length && segments[s].leg === l) {
      const segment = segments[s++]
      const from = leg[segment.from].sample.t
      const to = leg[segment.to].sample.t
      if (segment.stay || segment.slow) extend(from, to, segment)
      else close()
    }
    const last = leg[leg.length - 1].sample.t
    // A running recording that has heard nothing for liveGapS has stopped since its last fix.
    if (end > last && (!open || end - last >= o.liveGapS * 1000)) extend(last, end)
    const trailing = run as { start: number; end: number } | null
    if (open && trailing && trailing.end >= end && end - trailing.start >= o.minPauseS * 1000) paused = true
    close()
  })
  const pausedMs = pauses.reduce((sum, p) => sum + (p.end - p.start), 0)
  const movingMs = Math.max(0, elapsedMs - pausedMs)

  // Distance, cumulative along the legs, standing-still wander left out.
  const along = new Map<number, number>()
  let distanceM = 0
  {
    let k = 0
    legs.forEach((leg, l) => {
      if (leg.length) along.set(leg[0].index, distanceM)
      while (k < segments.length && segments[k].leg === l) {
        const segment = segments[k++]
        if (!segment.stay) distanceM += segment.metres
        along.set(leg[segment.to].index, distanceM)
      }
    })
  }

  // Speeds over a window, so one short segment cannot set the maximum.
  const windowMs = o.speedWindowS * 1000
  let maxSpeed: number | null = null
  let lastWindowSpeed: number | null = null
  legs.forEach((leg) => {
    for (let i = 1; i < leg.length; i++) {
      // At least the last segment, and as many before it as fit in the window.
      let j = i - 1
      while (j > 0 && leg[i].sample.t - leg[j - 1].sample.t <= windowMs) j--
      const ms = leg[i].sample.t - leg[j].sample.t
      if (ms < windowMs / 2) continue
      const metres = (along.get(leg[i].index) ?? 0) - (along.get(leg[j].index) ?? 0)
      const speed = metres / (ms / 1000)
      if (speed > limits.maxPlausibleSpeed) continue
      maxSpeed = Math.max(maxSpeed ?? 0, speed)
      lastWindowSpeed = speed
    }
  })
  const lastLeg = legs.at(-1)
  const lastFix = lastLeg?.at(-1)?.sample
  const recording = spans.length > 0 && spans[spans.length - 1].ended == null
  let currentSpeed: number | null = null
  if (recording && !paused && lastFix && now - lastFix.t <= o.liveGapS * 1000) {
    const doppler = (lastLeg ?? [])
      .slice(-3)
      .map((k) => k.sample.speed)
      .filter((v): v is number => finite(v) && v >= 0)
    currentSpeed = doppler.length ? median(doppler) : lastWindowSpeed
  }
  const averageSpeed = movingMs >= 1000 && distanceM > 0 ? distanceM / (movingMs / 1000) : null
  const pace = (speed: number | null) => (speed != null && speed >= limits.minMovingSpeed ? unitM / speed : null)

  // Elevation: DEM when given, else GPS altitude filtered.
  const dem = options.demElevations
  const useDem = !!dem && legs.some((leg) => leg.some((k) => finite(dem[k.index])))
  let dropped = 0
  const noiseM = useDem ? o.demElevationNoiseM : o.barometric ? o.barometerNoiseM : o.gpsElevationNoiseM
  const elevationAt = new Map<number, number>()
  const climbAt = new Map<number, number>()
  let ascentM = 0
  let descentM = 0
  for (const leg of legs) {
    const picked: { index: number; value: number }[] = []
    for (const k of leg) {
      if (useDem) {
        const v = dem![k.index]
        if (finite(v)) picked.push({ index: k.index, value: v })
        continue
      }
      const v = k.sample.altitude
      if (!finite(v)) continue
      const vertical = k.sample.altitudeAccuracy
      if (finite(vertical) && (vertical < 0 || vertical > o.maxVerticalAccuracyM)) {
        dropped++
        continue
      }
      // Altitude wanders while the phone stands still; keep only where the stay began.
      if (inStay.has(k.index) && !stayStart.has(k.index)) continue
      picked.push({ index: k.index, value: v })
    }
    if (!picked.length) continue
    // GPS altitude spikes for several fixes at a time. Pressure is averaged before it is kept, and a wider
    // median would shave every hilltop.
    const read = picked.map((p) => p.value)
    const values = useDem ? read : runningMedian(read, o.barometric ? 3 : 5)
    const climb = hysteresisClimb(values, noiseM)
    ascentM += climb.ascentM
    descentM += climb.descentM
    picked.forEach((p, i) => {
      elevationAt.set(p.index, values[i])
      if (climb.steps[i]) climbAt.set(p.index, climb.steps[i])
    })
  }
  const source: ElevationSource | null = elevationAt.size ? (useDem ? 'dem' : o.barometric ? 'barometer' : 'gps') : null
  const heights = [...elevationAt.values()]

  // Grade classes: stretches of about GRADE_STRETCH_M, classed by the smoothed elevation change across them.
  let grades: Record<GradeClass, GradeTotals> | null = null
  if (source) {
    const totals = (): GradeTotals => ({ movingMs: 0, distanceM: 0, ascentM: 0, descentM: 0 })
    const found: Record<GradeClass, GradeTotals> = { uphill: totals(), flat: totals(), downhill: totals() }
    let k = 0
    legs.forEach((leg, l) => {
      let metres = 0
      let ms = 0
      let start: number | undefined
      let latest: number | undefined
      const flush = () => {
        if (metres > 0 || ms > 0) {
          const change = start !== undefined && latest !== undefined ? latest - start : 0
          const grade = metres > 0 ? change / metres : 0
          const kind: GradeClass =
            grade > GRADE_CLASS_LIMIT ? 'uphill' : grade < -GRADE_CLASS_LIMIT ? 'downhill' : 'flat'
          const t = found[kind]
          t.movingMs += ms
          t.distanceM += metres
          t.ascentM += Math.max(0, change)
          t.descentM += Math.max(0, -change)
        }
        metres = ms = 0
        start = latest
      }
      start = leg.length ? elevationAt.get(leg[0].index) : undefined
      latest = start
      while (k < segments.length && segments[k].leg === l) {
        const segment = segments[k++]
        if (!segment.paused) {
          if (!segment.stay) metres += segment.metres
          ms += segment.ms
        }
        const v = elevationAt.get(leg[segment.to].index)
        if (v !== undefined) {
          latest = v
          if (start === undefined) start = v
        }
        if (metres >= GRADE_STRETCH_M || ms >= GRADE_STRETCH_MS) flush()
      }
      flush()
    })
    grades = found
  }

  // Splits by distance: moving time interpolated inside the segment that crosses a boundary.
  const splits: ActivitySplit[] = []
  {
    let distance = 0
    let moving = 0
    let up = 0
    let down = 0
    const push = (partial: boolean) => {
      splits.push({
        index: splits.length + 1,
        distanceM: distance,
        movingMs: moving,
        ascentM: up,
        descentM: down,
        pace: moving > 0 && distance > 0 ? (moving / 1000) * (unitM / distance) : null,
        partial,
      })
      distance = moving = up = down = 0
    }
    for (const segment of segments) {
      const leg = legs[segment.leg]
      let metres = segment.stay ? 0 : segment.metres
      let ms = segment.paused ? 0 : segment.ms
      while (metres > 0 && distance + metres >= unitM) {
        const f = (unitM - distance) / metres
        distance = unitM
        moving += ms * f
        metres -= metres * f
        ms -= ms * f
        push(false)
      }
      distance += metres
      moving += ms
      const step = climbAt.get(leg[segment.to].index)
      if (step) {
        if (step > 0) up += step
        else down -= step
      }
    }
    if (distance >= 1) push(true)
  }

  // Graph series.
  const count = o.seriesCount
  const elevationPositions: number[] = []
  const elevationValues: number[] = []
  for (const leg of legs)
    for (const k of leg) {
      const v = elevationAt.get(k.index)
      if (v !== undefined) {
        elevationPositions.push(along.get(k.index) ?? 0)
        elevationValues.push(v)
      }
    }
  const elevation =
    elevationValues.length >= 2 ? resampleEven(elevationPositions, elevationValues, count, distanceM) : []
  const speed: number[] = []
  if (elapsedMs > 0 && count >= 2) {
    const bins = new Array<number>(count).fill(0)
    const binMs = elapsedMs / count
    // Elapsed clock at a wall time: time inside the spans before it.
    const clock = (t: number) =>
      spans.reduce((sum, span, l) => sum + Math.max(0, Math.min(t, spanEnds[l]) - span.started), 0)
    for (const segment of segments) {
      if (segment.stay || segment.paused) continue
      const leg = legs[segment.leg]
      const a = clock(leg[segment.from].sample.t)
      const b = clock(leg[segment.to].sample.t)
      const first = Math.min(count - 1, Math.floor(a / binMs))
      const last = Math.min(count - 1, Math.floor(Math.max(a, b - 1) / binMs))
      for (let bin = first; bin <= last; bin++) {
        const overlap = Math.min(b, (bin + 1) * binMs) - Math.max(a, bin * binMs)
        if (overlap > 0 && b > a) bins[bin] += (segment.metres * overlap) / (b - a)
      }
    }
    for (const metres of bins) speed.push(Math.min(limits.maxPlausibleSpeed, metres / (binMs / 1000)))
  }

  return {
    activity,
    units,
    elapsedMs,
    movingMs,
    distanceM,
    averageSpeed,
    maxSpeed,
    currentSpeed,
    averagePace: pace(averageSpeed),
    currentPace: pace(currentSpeed),
    elevation: {
      source,
      ascentM,
      descentM,
      noiseM,
      dropped,
      // Reduced, not spread: a long recording has more fixes than a call may have arguments.
      minM: heights.length ? heights.reduce((a, b) => Math.min(a, b)) : null,
      maxM: heights.length ? heights.reduce((a, b) => Math.max(a, b)) : null,
    },
    pauses,
    paused,
    rejected,
    fixes: legs.reduce((n, leg) => n + leg.length, 0),
    splits,
    grades,
    series: { elevation, speed },
  }
}

function definedOnly<T extends object>(value: T): Partial<T> {
  return Object.fromEntries(Object.entries(value).filter(([, v]) => v !== undefined)) as Partial<T>
}

/** A saved track's fixes as samples, or null when they carry no times (an untimed track has no speeds). */
export function samplesFromFixes(
  points: readonly (readonly [number, number] | readonly number[])[],
  fixes: readonly { time?: string; accuracyM?: number; elevationM?: number }[] | undefined,
): { samples: ActivitySample[]; spans: ActivitySpan[] } | null {
  if (!fixes || fixes.length !== points.length || points.length < 2) return null
  const samples: ActivitySample[] = []
  for (let i = 0; i < points.length; i++) {
    const t = fixes[i].time ? Date.parse(fixes[i].time!) : NaN
    if (!Number.isFinite(t) || (samples.length && t <= samples[samples.length - 1].t)) continue
    samples.push({
      t,
      lon: points[i][0],
      lat: points[i][1],
      accuracy: fixes[i].accuracyM ?? null,
      altitude: fixes[i].elevationM ?? null,
    })
  }
  if (samples.length < 2) return null
  return { samples, spans: [{ started: samples[0].t, ended: samples[samples.length - 1].t }] }
}

/**
 * Auto-pause: the pauses `activityStats` finds (runs of standing still or crawling at least `minPauseS`
 * long), and whether a running recording is in one now. Proposals only: they never split or trim a track.
 */
export function proposePauses(
  samples: readonly ActivitySample[],
  spans: readonly ActivitySpan[],
  options: ActivityStatsOptions = {},
): { pauses: ActivityPause[]; paused: boolean } {
  const { pauses, paused } = activityStats(samples, spans, { ...options, seriesCount: 0 })
  return { pauses, paused }
}

/**
 * Personal Munter rates: how fast this person travels, measured on their own completed tracks, kept beside
 * the standard rates and used only once they accept them.
 *
 * The Munter method (Werner Munter, "3×3 Lawinen", 1997; the toolkit's `calculations/travel-time.ts`) counts a
 * route in units: one per horizontal kilometre, one per 100 m of climbing and one per 200 m of descent, and
 * divides by a rate in units an hour. A track gives both sides of that sum: its units (distance, climb and
 * descent after `activityStats`' filters) and the moving time it took. The rate for an activity is the pooled
 * ratio of all its trips' units to their hours, the ratio estimator of sampling theory (Cochran, "Sampling
 * Techniques", 3rd ed. 1977, ch. 6), so a long trip weighs more than a short one. Uphill, flat and downhill
 * rates come the same way from the stretches of each grade class (`ActivityStats.grades`). The spread of the
 * trips' own rates gives the confidence. `docs/activity-recording.md`, **Personal Munter rates**.
 *
 * Pure: no DOM, React Native or network access.
 */
import {
  MUNTER_RATES,
  munterUnits as unitsOfLeg,
  type TravelActivity,
} from '@pgmaps/geo-toolkit/calculations/travel-time'
import type { RecordingActivity } from './activities'
import type { ActivityStats, GradeClass, GradeTotals } from './trackStats'

/** The toolkit's Munter activities (`TravelActivity`) and its standard rates (`MUNTER_RATES`). */
export type MunterActivity = TravelActivity
export const STANDARD_MUNTER_RATES = MUNTER_RATES
export const MUNTER_ACTIVITIES: readonly { value: MunterActivity; label: string }[] = [
  { value: 'hike', label: 'Hiking' },
  { value: 'ski-tour', label: 'Ski touring (up and along)' },
  { value: 'ski-descent', label: 'Ski descent' },
  { value: 'snowshoe', label: 'Snowshoeing' },
  { value: 'difficult', label: 'Difficult terrain' },
]

/** Munter units: km + climb / 100 m + descent / 200 m (the toolkit's `munterUnits`). */
export const munterUnits = (distanceM: number, ascentM: number, descentM: number) =>
  unitsOfLeg({ distanceMeters: distanceM, ascentMeters: ascentM, descentMeters: descentM })

/** What a trip must have to count: enough moving time and enough of the thing measured. */
export const CALIBRATION_MINIMUMS = Object.freeze({
  /** A whole trip, or the stretches feeding one activity's rate. */
  movingHours: 0.5,
  units: 2,
  /** A class rate needs this much time on the class… */
  classHours: 0.25,
  /** …and an uphill or downhill class this much elevation change. */
  classElevationM: 100,
})

/** A trip's rate outside this range is a recording fault (a car ride, a lunch left in), not a pace. */
export const PLAUSIBLE_RATE = Object.freeze({ min: 0.5, max: 30 })

export type Confidence = 'low' | 'medium' | 'high'

export interface RateEstimate {
  /** Units an hour, pooled over the trips. */
  rate: number
  trips: number
  /** Coefficient of variation of the trips' own rates; null for one trip. */
  spread: number | null
  confidence: Confidence
}

export interface MunterProposal extends RateEstimate {
  activity: MunterActivity
  standardRate: number
  uphill?: RateEstimate
  flat?: RateEstimate
  downhill?: RateEstimate
}

/** A proposal the person accepted: Field keeps these and offers them to travel-time estimates. */
export interface PersonalMunterRate {
  rate: number
  trips: number
  confidence: Confidence
  uphill?: number
  flat?: number
  downhill?: number
  /** ISO time it was accepted. */
  acceptedAt: string
}
export type PersonalMunterRates = Partial<Record<MunterActivity, PersonalMunterRate>>

/** One completed trip: a track's statistics and the activity it was recorded as. */
export interface CalibrationTrip {
  /** Legs of one recording share a key and count as one trip. */
  key: string
  activity: RecordingActivity
  stats: Pick<ActivityStats, 'movingMs' | 'distanceM' | 'elevation' | 'grades'>
}

type Observation = { units: number; hours: number }
const emptyTotals = (): GradeTotals => ({ movingMs: 0, distanceM: 0, ascentM: 0, descentM: 0 })
const add = (a: GradeTotals, b: GradeTotals): GradeTotals => ({
  movingMs: a.movingMs + b.movingMs,
  distanceM: a.distanceM + b.distanceM,
  ascentM: a.ascentM + b.ascentM,
  descentM: a.descentM + b.descentM,
})
const unitsOf = (t: GradeTotals) => munterUnits(t.distanceM, t.ascentM, t.descentM)

/** Which Munter activity each class of a recording feeds. Bike and Other feed none: Munter is for foot and ski. */
function feeds(activity: RecordingActivity, kind: GradeClass): MunterActivity | null {
  if (activity === 'hike' || activity === 'snowshoe') return activity
  if (activity === 'ski-tour') return kind === 'downhill' ? 'ski-descent' : 'ski-tour'
  return null
}

function estimate(observations: Observation[]): RateEstimate | undefined {
  const usable = observations.filter((o) => {
    const rate = o.units / o.hours
    return o.hours > 0 && rate >= PLAUSIBLE_RATE.min && rate <= PLAUSIBLE_RATE.max
  })
  if (!usable.length) return undefined
  const units = usable.reduce((n, o) => n + o.units, 0)
  const hours = usable.reduce((n, o) => n + o.hours, 0)
  const rates = usable.map((o) => o.units / o.hours)
  let spread: number | null = null
  if (rates.length > 1) {
    const mean = rates.reduce((a, b) => a + b, 0) / rates.length
    const variance = rates.reduce((n, r) => n + (r - mean) ** 2, 0) / (rates.length - 1)
    spread = Math.sqrt(variance) / mean
  }
  const confidence: Confidence =
    spread === null ? 'low' : spread <= 0.15 && rates.length >= 4 ? 'high' : spread <= 0.3 ? 'medium' : 'low'
  return { rate: units / hours, trips: usable.length, spread, confidence }
}

/**
 * Personal rates proposed from completed trips, one per Munter activity that has enough of them. A proposal is
 * never applied here: the caller shows it beside the standard rate and keeps it only when the person accepts
 * (`acceptProposal`).
 */
export function proposeMunterRates(trips: readonly CalibrationTrip[]): MunterProposal[] {
  // Legs of one recording are summed into one trip first.
  const merged = new Map<string, { activity: RecordingActivity; grades: Record<GradeClass, GradeTotals> }>()
  for (const trip of trips) {
    if (!trip.stats.grades || !trip.stats.elevation.source) continue
    const id = trip.activity + ':' + trip.key
    const seen = merged.get(id) ?? {
      activity: trip.activity,
      grades: { uphill: emptyTotals(), flat: emptyTotals(), downhill: emptyTotals() },
    }
    for (const kind of ['uphill', 'flat', 'downhill'] as const)
      seen.grades[kind] = add(seen.grades[kind], trip.stats.grades[kind])
    merged.set(id, seen)
  }
  const whole = new Map<MunterActivity, Observation[]>()
  const byClass = new Map<string, Observation[]>()
  for (const { activity, grades } of merged.values()) {
    // Sum the classes feeding each Munter activity (a ski tour feeds two).
    const parts = new Map<MunterActivity, GradeTotals>()
    for (const kind of ['uphill', 'flat', 'downhill'] as const) {
      const target = feeds(activity, kind)
      if (!target) continue
      parts.set(target, add(parts.get(target) ?? emptyTotals(), grades[kind]))
      const t = grades[kind]
      const hours = t.movingMs / 3_600_000
      const change = kind === 'uphill' ? t.ascentM : kind === 'downhill' ? t.descentM : Infinity
      if (hours >= CALIBRATION_MINIMUMS.classHours && change >= CALIBRATION_MINIMUMS.classElevationM) {
        const key = target + ':' + kind
        byClass.set(key, [...(byClass.get(key) ?? []), { units: unitsOf(t), hours }])
      }
    }
    for (const [target, t] of parts) {
      const hours = t.movingMs / 3_600_000
      const units = unitsOf(t)
      if (hours >= CALIBRATION_MINIMUMS.movingHours && units >= CALIBRATION_MINIMUMS.units)
        whole.set(target, [...(whole.get(target) ?? []), { units, hours }])
    }
  }
  const proposals: MunterProposal[] = []
  for (const { value: activity } of MUNTER_ACTIVITIES) {
    const overall = estimate(whole.get(activity) ?? [])
    if (!overall) continue
    const proposal: MunterProposal = { activity, standardRate: STANDARD_MUNTER_RATES[activity], ...overall }
    for (const kind of ['uphill', 'flat', 'downhill'] as const) {
      const found = estimate(byClass.get(activity + ':' + kind) ?? [])
      if (found) proposal[kind] = found
    }
    proposals.push(proposal)
  }
  return proposals
}

/** The proposal as the person's rate, from the time they accepted it. */
export function acceptProposal(proposal: MunterProposal, acceptedAt: string): PersonalMunterRate {
  return {
    rate: round(proposal.rate),
    trips: proposal.trips,
    confidence: proposal.confidence,
    ...(proposal.uphill ? { uphill: round(proposal.uphill.rate) } : {}),
    ...(proposal.flat ? { flat: round(proposal.flat.rate) } : {}),
    ...(proposal.downhill ? { downhill: round(proposal.downhill.rate) } : {}),
    acceptedAt,
  }
}
const round = (v: number) => Math.round(v * 100) / 100

/**
 * Accepted rates by activity, as the toolkit's `profileTravelTime` takes them (`options.rate`). Activities
 * without one keep the standard rate there.
 */
export function personalRateOptions(rates: PersonalMunterRates | undefined): Partial<Record<MunterActivity, number>> {
  const out: Partial<Record<MunterActivity, number>> = {}
  for (const { value } of MUNTER_ACTIVITIES) {
    const rate = rates?.[value]?.rate
    if (rate) out[value] = rate
  }
  return out
}

const rateOk = (v: unknown): v is number =>
  typeof v === 'number' && Number.isFinite(v) && v >= PLAUSIBLE_RATE.min && v <= PLAUSIBLE_RATE.max
const CONFIDENCES: readonly Confidence[] = ['low', 'medium', 'high']

/** Stored rates, checked; anything unreadable is left out, never guessed. */
export function readPersonalRates(raw: unknown): PersonalMunterRates | undefined {
  if (!raw || typeof raw !== 'object' || Array.isArray(raw)) return undefined
  const out: PersonalMunterRates = {}
  for (const { value } of MUNTER_ACTIVITIES) {
    const r = (raw as Record<string, unknown>)[value] as Partial<PersonalMunterRate> | undefined
    if (
      !r ||
      typeof r !== 'object' ||
      !rateOk(r.rate) ||
      !Number.isInteger(r.trips) ||
      (r.trips as number) < 1 ||
      !CONFIDENCES.includes(r.confidence as Confidence) ||
      typeof r.acceptedAt !== 'string' ||
      !Number.isFinite(Date.parse(r.acceptedAt))
    )
      continue
    out[value] = {
      rate: r.rate,
      trips: r.trips as number,
      confidence: r.confidence as Confidence,
      ...(rateOk(r.uphill) ? { uphill: r.uphill } : {}),
      ...(rateOk(r.flat) ? { flat: r.flat } : {}),
      ...(rateOk(r.downhill) ? { downhill: r.downhill } : {}),
      acceptedAt: r.acceptedAt,
    }
  }
  return Object.keys(out).length ? out : undefined
}

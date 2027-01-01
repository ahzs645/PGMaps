/**
 * The phone's compass heading as the map uses it: true north from what the platform reports, smoothed
 * across north, sent on at most ten times a second, and written in the reader's bearing reference.
 *
 * Declination and the bearing arithmetic are the toolkit's (`calculations/geomagnetism.ts`, WMM2025;
 * `calculations/bearings.ts`), shared through `shared-paths.json`. Pure: no React Native or network access.
 */
import {
  bearingInReference,
  formatBearing,
  magneticToTrue,
  normalizeBearing,
  type BearingReference,
  type FormatBearingOptions,
} from '@pgmaps/geo-toolkit/calculations/bearings'
import { magneticDeclination } from '@pgmaps/geo-toolkit/calculations/geomagnetism'

export type { BearingReference }

/** What the platform reports (`expo-location`'s `LocationHeadingObject`): degrees, `trueHeading` −1 when unknown. */
export interface HeadingReading {
  trueHeading: number
  magHeading: number
  /** 0 (uncalibrated) to 3 (within about 20°), as `expo-location` reports it. */
  accuracy: number
}

/** Where the true heading came from: the platform's own, or the magnetic one corrected here by WMM2025. */
export type HeadingSource = 'true' | 'magnetic+declination'

export interface Place {
  lat: number
  lon: number
}

/**
 * The true heading for a reading: the platform's `trueHeading` when it gives one, else `magHeading` plus the
 * declination at `place` on `date`. `null` when neither can be had (no true heading and no place, or no number).
 */
/** Callers here pass epoch milliseconds (`Date.now()`); the model takes a `Date`, never a bare number. */
const asDate = (date: Date | number) => (typeof date === 'number' ? new Date(date) : date)

export function trueHeadingOf(
  reading: HeadingReading,
  place: Place | null,
  date: Date | number,
): { heading: number; source: HeadingSource } | null {
  if (Number.isFinite(reading.trueHeading) && reading.trueHeading >= 0)
    return { heading: normalizeBearing(reading.trueHeading), source: 'true' }
  if (!place || !Number.isFinite(reading.magHeading) || reading.magHeading < 0) return null
  const declination = magneticDeclination(place.lat, place.lon, asDate(date))
  if (!Number.isFinite(declination)) return null
  return { heading: magneticToTrue(reading.magHeading, declination), source: 'magnetic+declination' }
}

/** The signed turn from `from` to `to` the short way round, in (−180, 180]: 350° to 10° is +20. */
export function headingDelta(from: number, to: number): number {
  const d = ((((to - from) % 360) + 540) % 360) - 180
  return d === -180 ? 180 : d
}

/**
 * Time constant of the low-pass on the heading, ms. The platform already sends a reading only for a turn of a
 * degree or two, so the filter only has to round off those steps: in a steady turn the beam trails by the turn
 * rate × τ (3° at 40°/s), and after a stop it is within half a degree in about 2.5 τ.
 */
export const HEADING_SMOOTHING_MS = 80

/**
 * A circular low-pass: `previous` moved towards `next` the short way round by 1 − e^(−dt/τ), so 359° and 1°
 * average to 0°, never 180°. The first reading (no `previous`) is taken as it is.
 */
export function smoothHeading(
  previous: number | null,
  next: number,
  elapsedMs: number,
  timeConstantMs = HEADING_SMOOTHING_MS,
): number {
  if (previous === null || !Number.isFinite(previous)) return normalizeBearing(next)
  const weight = timeConstantMs <= 0 ? 1 : 1 - Math.exp(-Math.max(0, elapsedMs) / timeConstantMs)
  return normalizeBearing(previous + headingDelta(previous, next) * weight)
}

export interface HeadingSent {
  heading: number
  accuracy: number
  at: number
}

/** At most ten updates a second, and none for a turn under a degree. */
export const HEADING_THROTTLE = { minIntervalMs: 100, minChangeDegrees: 1 } as const

/**
 * Whether a smoothed heading is worth sending on to the map: the first one always; later ones once
 * `minIntervalMs` has passed and the heading turned by `minChangeDegrees` or more, or its accuracy changed.
 * A `settled` heading (the filter has reached the last reading) is sent for any change, so the beam ends where
 * the phone stopped.
 */
export function shouldSendHeading(
  last: HeadingSent | null,
  heading: number,
  accuracy: number,
  now: number,
  throttle: { minIntervalMs: number; minChangeDegrees: number } = HEADING_THROTTLE,
  settled = false,
): boolean {
  if (!last) return true
  if (now - last.at < throttle.minIntervalMs) return false
  const turn = Math.abs(headingDelta(last.heading, heading))
  return accuracy !== last.accuracy || turn >= throttle.minChangeDegrees || (settled && turn > 0)
}

/** How often the filter steps between readings, ms, and how close to the last reading it stops. */
export const HEADING_TICK_MS = 33
export const HEADING_SETTLE_DEGREES = 0.5

/** What a heading tracker step gives: a heading to send on (or none), and when to step again (ms, or never). */
export interface HeadingStep {
  send: HeadingSent | null
  wakeIn: number | null
}

/**
 * The heading between the platform's readings, which come only when the heading changes (about every degree on
 * iOS, every 2° or 50 ms on Android). `read` takes a reading; `tick` steps the low-pass towards the latest one.
 * Each returns what to send and when to call `tick` again: every `HEADING_TICK_MS` until the filter is within
 * `HEADING_SETTLE_DEGREES` of the reading (it then takes the reading exactly), and once more when the throttle
 * window ends if a heading is still held back, so the last one is never lost. Pure: the caller owns the clock
 * and the timer.
 */
export function createHeadingTracker(
  options: { timeConstantMs?: number; throttle?: { minIntervalMs: number; minChangeDegrees: number } } = {},
) {
  const timeConstantMs = options.timeConstantMs ?? HEADING_SMOOTHING_MS
  const throttle = options.throttle ?? HEADING_THROTTLE
  let target: number | null = null
  let smoothed: number | null = null
  let accuracy = 0
  let steppedAt = 0
  let sent: HeadingSent | null = null

  function tick(now: number): HeadingStep {
    if (target === null) return { send: null, wakeIn: null }
    // A long pause between steps (nothing to do, or a busy thread) counts as one tick, never as a jump.
    const elapsed = smoothed === null ? 0 : Math.min(Math.max(0, now - steppedAt), 2 * HEADING_TICK_MS)
    smoothed = smoothHeading(smoothed, target, elapsed, timeConstantMs)
    steppedAt = now
    const settled = Math.abs(headingDelta(smoothed, target)) < HEADING_SETTLE_DEGREES
    if (settled) smoothed = target
    let send: HeadingSent | null = null
    if (shouldSendHeading(sent, smoothed, accuracy, now, throttle, settled)) {
      sent = { heading: smoothed, accuracy, at: now }
      send = sent
    }
    if (!settled) return { send, wakeIn: HEADING_TICK_MS }
    const held = sent !== null && (sent.heading !== smoothed || sent.accuracy !== accuracy)
    return { send, wakeIn: held ? Math.max(1, sent!.at + throttle.minIntervalMs - now) : null }
  }

  return {
    read(heading: number, readingAccuracy: number, now: number): HeadingStep {
      target = normalizeBearing(heading)
      accuracy = readingAccuracy
      return tick(now)
    },
    tick,
  }
}

/**
 * Half the opening of the heading cone for a compass accuracy: iOS's levels mean under 20°, 35° and 50° of
 * uncertainty, and an uncalibrated compass (0) draws the widest.
 */
export function coneHalfAngle(accuracy: number | null): number {
  switch (accuracy) {
    case 3:
      return 20
    case 2:
      return 32
    case 1:
      return 45
    default:
      return 60
  }
}

/**
 * A true bearing written in the reader's reference ("047° T", "031° M"). A magnetic bearing needs a place for the
 * declination; with none the bearing is written as true, saying so with its "T".
 */
export function bearingLabel(
  trueBearing: number,
  reference: BearingReference,
  place: Place | null,
  date: Date | number,
  options: Omit<FormatBearingOptions, 'reference'> = {},
): string {
  if (reference === 'magnetic' && place) {
    const declination = magneticDeclination(place.lat, place.lon, asDate(date))
    if (Number.isFinite(declination))
      return formatBearing(bearingInReference(trueBearing, 'magnetic', declination), { ...options, reference })
  }
  return formatBearing(trueBearing, { ...options, reference: 'true' })
}

/** The declination at a place as the settings write it: "16.2° E", "3.4° W", "0.0°". */
export function declinationLabel(place: Place, date: Date | number): string {
  const declination = magneticDeclination(place.lat, place.lon, asDate(date))
  if (!Number.isFinite(declination)) return ''
  const rounded = Math.round(declination * 10) / 10
  if (rounded === 0) return '0.0°'
  return `${Math.abs(rounded).toFixed(1)}° ${rounded > 0 ? 'E' : 'W'}`
}

/** How the locate control follows the phone: not at all, its position, or its position and heading. */
export type FollowMode = 'off' | 'position' | 'heading'

/**
 * The next mode for a press of the locate control: off → position → position and heading → off. Without a
 * compass heading the press after "position" turns following off.
 */
export function nextFollowMode(mode: FollowMode, headingAvailable: boolean): FollowMode {
  if (mode === 'off') return 'position'
  if (mode === 'position') return headingAvailable ? 'heading' : 'off'
  return 'off'
}

/** A bearing reference read from saved data; anything else is the default, true north. */
export function readBearingReference(raw: unknown): BearingReference | undefined {
  return raw === 'true' || raw === 'magnetic' ? raw : undefined
}

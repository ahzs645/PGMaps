/**
 * Heights from a phone's pressure sensor, set to sea level by its GPS (`docs/activity-recording.md`,
 * **Barometer**). Pressure follows a metre of climbing that GPS altitude loses in its own wander, but drifts
 * with the weather and knows nothing of sea level; GPS altitude is noisy but does not drift. So the shape of
 * the climb comes from pressure and its level from the average difference to GPS over an hour round each fix.
 *
 * Pure: no DOM, React Native or network access; Hermes-safe.
 */
import type { ActivitySample } from './trackStats'

export interface PressureSample extends ActivitySample {
  /** Hectopascals, averaged since the fix before; null when the sensor said nothing. */
  pressure?: number | null
}

/** Half the span the level is averaged over: long enough to quiet GPS, short enough to follow the weather. */
export const CALIBRATION_HALF_MS = 30 * 60_000
/** A GPS altitude with a worse vertical accuracy does not set the level. */
const MAX_REFERENCE_ACCURACY_M = 20
/** Fewer GPS altitudes than this cannot set a level. */
const MIN_REFERENCES = 5
/** The sensor must have covered this share of the track, or its gaps would hide climbs. */
const MIN_COVERAGE = 0.9
/** Pressures at the ground anywhere on Earth. */
const LOWEST_HPA = 300
const HIGHEST_HPA = 1100

const finite = (v: unknown): v is number => typeof v === 'number' && Number.isFinite(v)
export const validPressure = (v: unknown): v is number => finite(v) && v >= LOWEST_HPA && v <= HIGHEST_HPA

/** Height in the standard atmosphere (ICAO Doc 7488), metres, right only up to a slowly changing level. */
export function pressureAltitude(hPa: number): number {
  return 44_330.77 * (1 - (hPa / 1013.25) ** 0.190263)
}

/**
 * The samples with their altitudes read from pressure, or null when the sensor cannot carry the track: too
 * few readings, or too few GPS altitudes to set its level.
 */
export function barometricSamples<T extends PressureSample>(samples: readonly T[]): T[] | null {
  const heights = samples.map((s) => (validPressure(s.pressure) ? pressureAltitude(s.pressure) : null))
  const read = heights.filter((h) => h !== null).length
  if (samples.length < 2 || read < samples.length * MIN_COVERAGE) return null

  // Prefix sums of the weighted difference GPS − pressure, so each fix's average costs the same.
  const weights = [0]
  const sums = [0]
  let references = 0
  samples.forEach((s, i) => {
    const h = heights[i]
    let weight = 0
    let difference = 0
    if (h !== null && finite(s.altitude)) {
      const accuracy = finite(s.altitudeAccuracy) ? s.altitudeAccuracy : MAX_REFERENCE_ACCURACY_M
      if (accuracy >= 0 && accuracy <= MAX_REFERENCE_ACCURACY_M) {
        weight = 1 / Math.max(accuracy, 3) ** 2
        difference = s.altitude - h
        references++
      }
    }
    weights.push(weights[i] + weight)
    sums.push(sums[i] + weight * difference)
  })
  if (references < MIN_REFERENCES) return null
  const overall = sums[samples.length] / weights[samples.length]

  let from = 0
  let to = 0
  return samples.map((s, i) => {
    while (samples[from].t < s.t - CALIBRATION_HALF_MS) from++
    while (to < samples.length && samples[to].t <= s.t + CALIBRATION_HALF_MS) to++
    const weight = weights[to] - weights[from]
    const level = weight > 0 ? (sums[to] - sums[from]) / weight : overall
    const h = heights[i]
    return { ...s, altitude: h === null ? null : h + level, altitudeAccuracy: null }
  })
}

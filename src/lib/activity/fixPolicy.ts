/**
 * Which GPS fixes a recorded track keeps, and how often the phone is asked for one: a typed policy with three
 * presets. `default` is exactly what Field did before the policy existed (25 m accuracy, 5 m apart, 15 s old at
 * most; background updates every 3 s or 5 m at Core Location's ten-metre accuracy), so choosing nothing changes
 * nothing. `docs/activity-recording.md`, **Fix policy**.
 *
 * Pure: no DOM, React Native or network access.
 */

export type FixPolicyId = 'default' | 'precise' | 'battery'

/** The accuracy level asked of the platform, by expo-location's names. */
export type FixAccuracyLevel = 'balanced' | 'high' | 'highest' | 'navigation'

export interface FixPolicy {
  id: FixPolicyId
  label: string
  /** A fix with a larger reported horizontal accuracy radius, metres, is dropped. */
  maxAccuracyM: number
  /** A fix closer than this to the last kept one, metres, is dropped (jitter while standing still). */
  minStepM: number
  /** A fix older than this when it arrives, milliseconds, is dropped (a cached position). */
  maxAgeMs: number
  /** Background updates: at most every this many milliseconds… */
  timeIntervalMs: number
  /** …and only after the phone has moved this far, metres. */
  distanceIntervalM: number
  accuracy: FixAccuracyLevel
  /** One line on what it means for the person choosing. */
  summary: string
}

/** A fix's time may run this far ahead of the phone's clock (clock skew), whatever the policy. */
export const FIX_FUTURE_TOLERANCE_MS = 1000

export const FIX_POLICIES: Readonly<Record<FixPolicyId, FixPolicy>> = Object.freeze({
  default: {
    id: 'default',
    label: 'Standard',
    maxAccuracyM: 25,
    minStepM: 5,
    maxAgeMs: 15_000,
    timeIntervalMs: 3000,
    distanceIntervalM: 5,
    accuracy: 'high',
    summary: 'Keeps fixes within 25 m, at least 5 m apart. Good for walking and skiing under most tree cover.',
  },
  precise: {
    id: 'precise',
    label: 'Precise',
    maxAccuracyM: 15,
    minStepM: 2,
    maxAgeMs: 10_000,
    timeIntervalMs: 1000,
    distanceIntervalM: 2,
    accuracy: 'highest',
    summary:
      'Keeps fixes within 15 m, at least 2 m apart, asking every second. Finer lines in the open; drops more fixes under canopy and uses more battery.',
  },
  battery: {
    id: 'battery',
    label: 'Battery saver',
    maxAccuracyM: 40,
    minStepM: 15,
    maxAgeMs: 30_000,
    timeIntervalMs: 10_000,
    distanceIntervalM: 15,
    accuracy: 'high',
    summary:
      'Keeps fixes within 40 m, at least 15 m apart, waking the app at most every 10 s. Coarser line and speeds; for long days.',
  },
})

export const FIX_POLICY_IDS = Object.keys(FIX_POLICIES) as FixPolicyId[]
export const DEFAULT_FIX_POLICY = FIX_POLICIES.default

export function isFixPolicyId(value: unknown): value is FixPolicyId {
  return typeof value === 'string' && FIX_POLICY_IDS.includes(value as FixPolicyId)
}

/** The policy named `id`, or the default for anything else (an older build's journal, a typo). */
export function fixPolicy(id: unknown): FixPolicy {
  return isFixPolicyId(id) ? FIX_POLICIES[id] : DEFAULT_FIX_POLICY
}

export interface CandidateFix {
  lon: number
  lat: number
  accuracyM: number | null | undefined
  /** Milliseconds since 1970. */
  at: number
}

/**
 * Whether a fix is fresh and accurate enough to record under `policy`. The distance from the last kept point
 * is the caller's (`metresFromLast`, null for the first point), so this stays free of geometry imports.
 */
export function fixQualifies(
  fix: CandidateFix,
  now: number,
  metresFromLast: number | null,
  policy: FixPolicy = DEFAULT_FIX_POLICY,
): boolean {
  if (
    !Number.isFinite(fix.lon) ||
    !Number.isFinite(fix.lat) ||
    Math.abs(fix.lon) > 180 ||
    Math.abs(fix.lat) > 90 ||
    !Number.isFinite(fix.at) ||
    fix.at > now + FIX_FUTURE_TOLERANCE_MS ||
    now - fix.at > policy.maxAgeMs ||
    fix.accuracyM == null ||
    !Number.isFinite(fix.accuracyM) ||
    fix.accuracyM < 0 ||
    fix.accuracyM > policy.maxAccuracyM
  )
    return false
  return metresFromLast == null || metresFromLast >= policy.minStepM
}

/**
 * Seconds without a fix after which a running recording counts as stopped (`activityStats`' `liveGapS`):
 * long enough that walking at 1 m/s under this policy's distance interval still sends a fix in time.
 */
export function liveGapSeconds(policy: FixPolicy = DEFAULT_FIX_POLICY): number {
  return Math.max(30, (2 * policy.distanceIntervalM) / 1, (3 * policy.timeIntervalMs) / 1000)
}

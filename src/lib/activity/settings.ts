/**
 * Field's activity-recording settings: the activity last picked, the fix policy, auto-pause and the personal
 * Munter rates the person accepted. Small enough for the app's state document (`apps/mobile/src/storage/state.ts`).
 *
 * Pure: no DOM, React Native or network access.
 */
import { isRecordingActivity, type RecordingActivity } from './activities'
import { isFixPolicyId, type FixPolicyId } from './fixPolicy'
import { readWalkAlerts, type WalkAlertSettings } from './walkAlerts'
import { readPersonalRates, type PersonalMunterRates } from './munterProfiles'

export interface ActivitySettings {
  /** The activity the next recording starts as. */
  activity?: RecordingActivity
  /** Unset is the default policy. */
  fixPolicy?: FixPolicyId
  /** When on, the headline clock is moving time and "Auto-paused" shows while standing still. */
  autoPause?: boolean
  munter?: PersonalMunterRates
  /** What the phone buzzes for on a recorded walk; unset is the defaults. */
  walkAlerts?: WalkAlertSettings
}

/** The stored settings, checked: each unreadable value is dropped on its own; undefined when nothing is left. */
export function readActivitySettings(raw: unknown): ActivitySettings | undefined {
  if (!raw || typeof raw !== 'object' || Array.isArray(raw)) return undefined
  const r = raw as Record<string, unknown>
  const munter = readPersonalRates(r.munter)
  const walkAlerts = readWalkAlerts(r.walkAlerts)
  const out: ActivitySettings = {
    ...(isRecordingActivity(r.activity) ? { activity: r.activity } : {}),
    ...(isFixPolicyId(r.fixPolicy) && r.fixPolicy !== 'default' ? { fixPolicy: r.fixPolicy } : {}),
    ...(r.autoPause === true ? { autoPause: true } : {}),
    ...(munter ? { munter } : {}),
    ...(walkAlerts ? { walkAlerts } : {}),
  }
  return Object.keys(out).length ? out : undefined
}

/** `settings` with `patch` applied, emptied values removed. */
export function withActivitySettings(
  settings: ActivitySettings | undefined,
  patch: Partial<ActivitySettings>,
): ActivitySettings | undefined {
  return readActivitySettings({ ...settings, ...patch })
}

/**
 * What a recorded track was: the activity a person picks when they start recording, and the speeds that
 * tell moving from standing still and a real fix from a GPS jump for it (`docs/activity-recording.md`).
 *
 * Pure: no DOM, React Native or network access. Field and the web read the same table.
 */

export type RecordingActivity = 'hike' | 'ski-tour' | 'snowshoe' | 'bike' | 'other'

export const RECORDING_ACTIVITIES: readonly { value: RecordingActivity; label: string }[] = [
  { value: 'hike', label: 'Hike' },
  { value: 'ski-tour', label: 'Ski tour' },
  { value: 'snowshoe', label: 'Snowshoe' },
  { value: 'bike', label: 'Bike' },
  { value: 'other', label: 'Other' },
]

export interface ActivityLimits {
  /** Metres a second below which a stretch between two fixes counts as standing still. */
  minMovingSpeed: number
  /** Metres a second above which a stretch is a GPS jump, not travel: the fix that made it is dropped. */
  maxPlausibleSpeed: number
}

/**
 * Walking pace is 1.2 to 1.5 m/s on the flat and well under 1 m/s on a steep skin track or in deep snow, so
 * 0.3 m/s (about 1 km/h) separates slow travel from standing about. A person on foot rarely passes 6 m/s
 * (a sprint); a skier descending or a cyclist can pass 20 m/s, so those allow 30 m/s. "Other" covers anything,
 * a car included.
 */
export const ACTIVITY_LIMITS: Readonly<Record<RecordingActivity, ActivityLimits>> = Object.freeze({
  hike: { minMovingSpeed: 0.3, maxPlausibleSpeed: 6 },
  snowshoe: { minMovingSpeed: 0.3, maxPlausibleSpeed: 5 },
  'ski-tour': { minMovingSpeed: 0.3, maxPlausibleSpeed: 30 },
  bike: { minMovingSpeed: 0.8, maxPlausibleSpeed: 30 },
  other: { minMovingSpeed: 0.3, maxPlausibleSpeed: 70 },
})

export function isRecordingActivity(value: unknown): value is RecordingActivity {
  return typeof value === 'string' && RECORDING_ACTIVITIES.some((a) => a.value === value)
}

export const activityLabel = (activity: RecordingActivity | undefined) =>
  RECORDING_ACTIVITIES.find((a) => a.value === activity)?.label ?? 'Activity'

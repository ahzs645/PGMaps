import { trackSummary, type TrackSample as Sample, type RecordingSpan } from '@/lib/fieldNotes/track'
import { isRecordingActivity, type RecordingActivity } from '@/lib/activity/activities'
import { fixPolicy, type FixAccuracyLevel, type FixPolicyId } from '@/lib/activity/fixPolicy'
import * as Location from 'expo-location'
import * as Tasks from 'expo-task-manager'
import { randomUUID } from 'expo-crypto'
import { openDatabaseSync, type SQLiteDatabase } from 'expo-sqlite'
import { acceptsFix, pointLimit, validSurvey, type Survey } from '../field/survey'
import { validAltitude } from './useLocation'

const name = 'pgmaps-field-route-v1'
let journal: SQLiteDatabase | undefined
function database() {
  if (!journal) {
    const db = openDatabaseSync('field-track.db')
    db.execSync(
      'PRAGMA secure_delete=ON; CREATE TABLE IF NOT EXISTS route (singleton INTEGER PRIMARY KEY CHECK(singleton=1), id TEXT, started INTEGER, stopped INTEGER, problem TEXT); CREATE TABLE IF NOT EXISTS fixes (t INTEGER PRIMARY KEY, lon REAL, lat REAL, accuracy REAL, altitude REAL)',
    )
    // Existing journals predate pause/resume. Seed one segment without touching fixes.
    db.execSync(`CREATE TABLE IF NOT EXISTS segments (started INTEGER PRIMARY KEY, ended INTEGER);
      INSERT OR IGNORE INTO segments SELECT started, CASE WHEN stopped=1 THEN COALESCE((SELECT max(t) FROM fixes),started) ELSE NULL END FROM route`)
    // Activity recording (docs/activity-recording.md) adds side tables rather than columns: an older build
    // still writes route and fixes by position, and ignores tables it does not know.
    db.execSync(`CREATE TABLE IF NOT EXISTS fix_extra (t INTEGER PRIMARY KEY, altitudeAccuracy REAL, speed REAL);
      CREATE TABLE IF NOT EXISTS route_options (singleton INTEGER PRIMARY KEY CHECK(singleton=1), activity TEXT, policy TEXT)`)
    journal = db
  }
  return journal
}
type Row = { id: string; started: number; stopped: number; problem: string | null }
const route = () => database().getFirstSync<Row>('SELECT * FROM route')
function samples() {
  return database().getAllSync<Sample>(
    'SELECT f.t, f.lon, f.lat, f.accuracy, f.altitude, x.altitudeAccuracy, x.speed FROM fixes f LEFT JOIN fix_extra x ON x.t=f.t ORDER BY f.t',
  )
}
/** The activity and fix policy the recording was started with; a journal from before them has neither. */
function options() {
  const row = database().getFirstSync<{ activity: string | null; policy: string | null }>(
    'SELECT activity, policy FROM route_options',
  )
  return {
    activity: isRecordingActivity(row?.activity) ? row.activity : undefined,
    policy: fixPolicy(row?.policy),
  }
}
function spans() {
  return database().getAllSync<RecordingSpan>('SELECT * FROM segments ORDER BY started')
}
function tracks(id: string, legs: Sample[][], activity?: RecordingActivity): Survey[] {
  return legs.map((rows, i) => ({
    kind: 'track',
    ...(activity ? { activity } : {}),
    id: i === 0 ? id : id + '-' + rows[0].t,
    title: 'Background GPS track' + (legs.length > 1 ? ' · ' + (i + 1) : ''),
    at: new Date(rows[0].t).toISOString(),
    points: rows.map((v) => [v.lon, v.lat]),
    fixes: rows.map((v) => ({
      time: new Date(v.t).toISOString(),
      accuracyM: v.accuracy,
      elevationM: validAltitude(v.altitude, v.altitudeAccuracy),
    })),
  }))
}
export function progress() {
  const current = route()
  if (!current) return null
  const rows = samples()
  const recorded = spans()
  const { activity, policy } = options()
  const { legs, ...stats } = trackSummary(rows, recorded, Date.now())
  return {
    ...current,
    count: rows.length,
    ...stats,
    activity,
    policy,
    samples: rows,
    spans: recorded,
    tracks: tracks(current.id, legs, activity),
  }
}
function pause(problem?: string, interrupted = false) {
  const db = database()
  db.withTransactionSync(() => {
    db.runSync('UPDATE route SET stopped=1,problem=?', problem ?? null)
    db.runSync(
      'UPDATE segments SET ended=max(started,COALESCE((SELECT max(t) FROM fixes),started),?) WHERE ended IS NULL',
      interrupted ? 0 : Date.now(),
    )
  })
}
export function recoverInterrupted() {
  const current = route()
  if (current && !current.stopped) pause('Recording was interrupted. Review the last fix before resuming.', true)
}
export async function registered() {
  return Location.hasStartedLocationUpdatesAsync(name)
}
export async function stopRoute() {
  pause(route()?.problem ?? undefined)
  if (await registered()) await Location.stopLocationUpdatesAsync(name)
}
Tasks.defineTask<{ locations: Location.LocationObject[] }>(name, async ({ data, error }) => {
  try {
    const current = route()
    if (!current || current.stopped) return
    // Core Location reports a transient locationUnknown while reacquiring a fix.
    if (error && /kCLErrorDomain Code=0\b/.test(error.message)) return
    if (error) throw Error(error.message)
    const db = database()
    let last = db.getFirstSync<Sample>('SELECT * FROM fixes ORDER BY t DESC LIMIT 1')
    let count = db.getFirstSync<{ n: number }>('SELECT count(*) AS n FROM fixes')!.n
    const since = db.getFirstSync<{ started: number }>('SELECT started FROM segments WHERE ended IS NULL')?.started
    if (!since) return
    if (last && last.t < since) last = null
    const { policy } = options()
    for (const p of data.locations) {
      const { longitude: lon, latitude: lat, accuracy, altitude, altitudeAccuracy, speed } = p.coords
      const t = Math.round(p.timestamp)
      if (
        t < (last ? last.t + 1 : since) ||
        !acceptsFix(last ? [[last.lon, last.lat]] : [], { lon, lat, accuracyM: accuracy, at: t }, Date.now(), policy)
      )
        continue
      if (count >= pointLimit) break
      const written = db.runSync(
        'INSERT OR IGNORE INTO fixes SELECT ?,?,?,?,? FROM route WHERE id=? AND stopped=0 AND EXISTS (SELECT 1 FROM segments WHERE started=? AND ended IS NULL)',
        t,
        lon,
        lat,
        accuracy,
        altitude,
        current.id,
        since,
      )
      const vertical = finiteOrNull(altitudeAccuracy)
      const moving = finiteOrNull(speed)
      if (written.changes && (vertical !== null || (moving !== null && moving >= 0)))
        db.runSync(
          'INSERT OR REPLACE INTO fix_extra VALUES(?,?,?)',
          t,
          vertical,
          moving !== null && moving >= 0 ? moving : null,
        )
      last = { t, lon, lat, accuracy: accuracy!, altitude }
      count++
    }
    if (count >= pointLimit) await stopRoute()
  } catch (e) {
    try {
      pause(String(e))
    } finally {
      if (await registered()) await Location.stopLocationUpdatesAsync(name)
    }
  }
})
const finiteOrNull = (v: number | null | undefined) => (typeof v === 'number' && Number.isFinite(v) ? v : null)

/** expo-location's accuracy for a policy's level. */
function accuracyOf(level: FixAccuracyLevel) {
  const { Balanced, High, Highest, BestForNavigation } = Location.Accuracy
  return { balanced: Balanced, high: High, highest: Highest, navigation: BestForNavigation }[level]
}

/** Starts a recording, or resumes the paused one; a recording keeps the activity and fix policy it started with. */
export async function startRoute(resume = false, choice: { activity?: RecordingActivity; policy?: FixPolicyId } = {}) {
  const previous = progress()
  if ((resume ? !previous?.stopped || previous.count >= pointLimit : !!previous) || (await registered()))
    throw Error('Finish the previous track first.')
  if (!(await Location.requestForegroundPermissionsAsync()).granted) throw Error('Allow phone location first.')
  const requested = await Location.requestBackgroundPermissionsAsync()
  if (!requested.granted) {
    // The native "Always" sheet can finish after the request promise.
    for (let i = 0; i < 12; i++) {
      if ((await Location.getBackgroundPermissionsAsync()).granted) break
      if (i === 11) throw Error('Allow background location for this option. Foreground tracks remain available.')
      await new Promise<void>((resolve) => setTimeout(resolve, 400))
    }
  }
  const db = database()
  const started = Date.now()
  const policy = previous ? previous.policy : fixPolicy(choice.policy)
  db.withTransactionSync(() => {
    if (previous) {
      if (started <= (previous.last?.t ?? previous.started)) throw Error('Check the device clock before resuming.')
      db.runSync('UPDATE route SET stopped=0,problem=NULL WHERE id=?', previous.id)
    } else db.runSync('INSERT INTO route VALUES(1,?,?,0,NULL)', randomUUID(), started)
    db.runSync('INSERT INTO segments VALUES(?,NULL)', started)
    // A journal from before route_options resumes under the default policy, as it was recorded.
    if (previous) db.runSync('INSERT OR IGNORE INTO route_options VALUES(1,NULL,?)', policy.id)
    else db.runSync('INSERT OR REPLACE INTO route_options VALUES(1,?,?)', choice.activity ?? null, policy.id)
  })
  try {
    await Location.startLocationUpdatesAsync(name, {
      accuracy: accuracyOf(policy.accuracy),
      timeInterval: policy.timeIntervalMs,
      distanceInterval: policy.distanceIntervalM,
      showsBackgroundLocationIndicator: true,
      pausesUpdatesAutomatically: false,
      foregroundService: {
        notificationTitle: 'PGMaps Field is recording',
        notificationBody: 'Open Measurements to stop and save the route.',
        killServiceOnDestroy: true,
      },
    })
  } catch (e) {
    pause(String(e))
    throw e
  }
}
export async function clearRoute() {
  await stopRoute()
  database().execSync(
    'BEGIN IMMEDIATE; DELETE FROM fixes; DELETE FROM fix_extra; DELETE FROM segments; DELETE FROM route; DELETE FROM route_options; COMMIT',
  )
}
export async function finishRoute() {
  await stopRoute()
  const recording = progress()
  if (!recording?.tracks.length || !recording.tracks.every(validSurvey))
    throw Error('A track needs two accurate fixes in the same recording segment. Your journal is still available.')
  return recording.tracks
}

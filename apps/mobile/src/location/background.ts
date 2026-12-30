import { followFix, startWalk as startNavigation, type Walk } from '@/lib/routeTools/hikeNavigation'
import { cumulativeMetres } from '@/lib/routeTools/geometry'
import { splitLeg, trackSummary, type TrackSample as Sample, type RecordingSpan } from '@/lib/fieldNotes/track'
import { isRecordingActivity, type RecordingActivity } from '@/lib/activity/activities'
import { fixPolicy, type FixAccuracyLevel, type FixPolicyId } from '@/lib/activity/fixPolicy'
import {
  startWalk,
  stepWalk,
  turnBackDelay,
  type WalkAlertSettings,
  type WalkProgress,
  type WalkRoute,
} from '@/lib/activity/walkAlerts'
import type { DistanceUnits } from '@/lib/activity/trackStats'
import * as Location from 'expo-location'
import * as Tasks from 'expo-task-manager'
import { randomUUID } from 'expo-crypto'
import { openDatabaseSync, type SQLiteDatabase } from 'expo-sqlite'
import { barometricSamples } from '@/lib/activity/barometer'
import { startPressure, stopPressure, takePressure } from './pressure'
import { acceptsFix, pointLimit, recordingLimit, validSurvey, type Survey } from '../field/survey'
import { validAltitude } from './useLocation'
import { cancelTurnBack, giveAlerts, scheduleTurnBack } from './walkAlerts'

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
      CREATE TABLE IF NOT EXISTS route_options (singleton INTEGER PRIMARY KEY CHECK(singleton=1), activity TEXT, policy TEXT);
      CREATE TABLE IF NOT EXISTS fix_pressure (t INTEGER PRIMARY KEY, hPa REAL);
      CREATE TABLE IF NOT EXISTS walk (singleton INTEGER PRIMARY KEY CHECK(singleton=1), route TEXT, choice TEXT, progress TEXT)`)
    journal = db
  }
  return journal
}
type Row = { id: string; started: number; stopped: number; problem: string | null }
const route = () => database().getFirstSync<Row>('SELECT * FROM route')
// A written fix never changes, so a refresh reads only what came since the last one.
let held: { id: string; rows: Sample[] } | undefined
function samples(id: string) {
  const after = (t: number) =>
    database().getAllSync<Sample>(
      'SELECT f.t, f.lon, f.lat, f.accuracy, f.altitude, x.altitudeAccuracy, x.speed, p.hPa AS pressure FROM fixes f LEFT JOIN fix_extra x ON x.t=f.t LEFT JOIN fix_pressure p ON p.t=f.t WHERE f.t>? ORDER BY f.t',
      t,
    )
  if (held?.id === id && held.rows.length) {
    const fresh = after(held.rows[held.rows.length - 1].t)
    if (fresh.length) held = { id, rows: held.rows.concat(fresh) }
    const { n } = database().getFirstSync<{ n: number }>('SELECT count(*) AS n FROM fixes')!
    if (n === held.rows.length) return held.rows
  }
  held = { id, rows: after(-1) }
  return held.rows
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
/** What the phone buzzes for on this recording, and the planned way it follows, if any. */
/** A saved trail association lives only in this device's recording journal. */
export type RecordedRoute = WalkRoute & { library?: { id: string; hash: string } }
type JournalProgress = WalkProgress & { navigation?: Walk }
export type WalkChoice = { alerts?: WalkAlertSettings; units?: DistanceUnits }
function walk() {
  const row = database().getFirstSync<{ route: string | null; choice: string; progress: string }>('SELECT * FROM walk')
  if (!row) return
  return {
    route: row.route ? (JSON.parse(row.route) as RecordedRoute) : undefined,
    choice: JSON.parse(row.choice) as WalkChoice,
    progress: JSON.parse(row.progress) as JournalProgress,
  }
}
/** Recording time up to `t`, pauses left out. */
const activeMs = (t: number) => spans().reduce((sum, s) => sum + Math.max(0, Math.min(s.ended ?? t, t) - s.started), 0)

/** An alert that fails is never a reason to stop recording. */
async function quietly(job: () => Promise<unknown>) {
  try {
    await job()
  } catch (error) {
    console.warn('Walk alert', error)
  }
}
/** Sets the phone's own turn-back alert for a running recording, or removes it. */
async function keepTurnBack() {
  const current = route()
  const now = walk()
  const alerts = now?.choice.alerts
  const running = current && !current.stopped && !now?.progress.turnedBack
  const delay = running ? turnBackDelay(alerts, activeMs(Date.now()), now?.route) : null
  if (delay === null || !alerts?.turnBack) await cancelTurnBack()
  else await scheduleTurnBack(alerts.turnBack, delay)
}
async function follow(
  fixes: { t: number; lon: number; lat: number; accuracy: number }[],
  since: number,
  activity?: RecordingActivity,
) {
  const now = walk()
  if (!now || !fixes.length) return
  let { progress } = now
  const { alerts: settings, units } = now.choice
  const path = now.route?.library ? now.route.path : undefined
  const line = path ? { points: path, distances: cumulativeMetres(path) } : undefined
  let navigation = progress.navigation
  const before = navigation?.warning
  const heard = fixes.flatMap(({ t, lon, lat, accuracy }) => {
    if (line) {
      const prior = navigation ?? startNavigation()
      // Match accepted fixes in timestamp order, including a delayed background batch.
      navigation = followFix(line, prior, { point: [lon, lat], at: t, accuracy }, false, t)
    }
    const fix = { point: [lon, lat] as [number, number], t, activeMs: activeMs(t), since }
    const step = stepWalk(progress, fix, { route: now.route, settings, units, activity })
    progress = step.progress
    return step.alerts
  })
  if (navigation) {
    progress.navigation = navigation
    if (navigation.warning && !before && navigation.fix && Math.abs(Date.now() - navigation.fix.at) <= 45000)
      heard.push({ kind: 'off-route', title: 'Off route', body: 'Stop and check your position and the trail signs.' })
  }
  // Kept before anything is said, so an app restarted in between does not say it twice.
  database().runSync('UPDATE walk SET progress=?', JSON.stringify(progress))
  await giveAlerts(heard)
}
/** Applies changed settings to the recording that is running. */
export async function chooseWalkAlerts(choice: WalkChoice) {
  if (!walk()) return
  database().runSync('UPDATE walk SET choice=?', JSON.stringify(choice))
  await quietly(keepTurnBack)
}
function spans() {
  return database().getAllSync<RecordingSpan>('SELECT * FROM segments ORDER BY started')
}
/** One saved track for each unbroken stretch, and more where a stretch is too long for one. */
function tracks(id: string, legs: Sample[][], activity?: RecordingActivity, barometric = false): Survey[] {
  const parts = legs.flatMap((leg) => splitLeg(leg, pointLimit))
  return parts.map((rows, i) => ({
    kind: 'track',
    ...(activity ? { activity } : {}),
    ...(barometric ? { barometric } : {}),
    id: i === 0 ? id : id + '-' + rows[0].t,
    title: 'Background GPS track' + (parts.length > 1 ? ' · ' + (i + 1) : ''),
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
  const raw = samples(current.id)
  const heights = barometricSamples(raw)
  const rows = heights ?? raw
  const recorded = spans()
  const { activity, policy } = options()
  const saved = walk()
  const planned = saved?.route
  const { legs, ...stats } = trackSummary(rows, recorded, Date.now())
  return {
    ...current,
    count: rows.length,
    ...stats,
    activity,
    policy,
    /** The planned loop or route being followed. */
    walk: planned && {
      kind: planned.kind,
      name: planned.name,
      ...(planned.library ? { library: planned.library } : {}),
    },
    navigation: saved?.progress.navigation,
    samples: rows,
    /** The heights are the barometer's, set by the GPS. */
    barometric: !!heights,
    spans: recorded,
    tracks: tracks(current.id, legs, activity, !!heights),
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
/** Closes a recording the phone ended without the person, and says whether it did. Every fix it had is kept. */
export function recoverInterrupted() {
  const current = route()
  if (!current || current.stopped) return false
  pause('Recording was interrupted. Review the last fix before resuming.', true)
  return true
}
export async function registered() {
  return Location.hasStartedLocationUpdatesAsync(name)
}
export async function stopRoute() {
  pause(route()?.problem ?? undefined)
  stopPressure()
  if (await registered()) await Location.stopLocationUpdatesAsync(name)
  await quietly(cancelTurnBack)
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
    const { policy, activity } = options()
    const heard: Parameters<typeof follow>[0] = []
    for (const p of data.locations) {
      const { longitude: lon, latitude: lat, accuracy, altitude, altitudeAccuracy, speed } = p.coords
      const t = Math.round(p.timestamp)
      if (
        t < (last ? last.t + 1 : since) ||
        !acceptsFix(last ? [[last.lon, last.lat]] : [], { lon, lat, accuracyM: accuracy, at: t }, Date.now(), policy)
      )
        continue
      if (count >= recordingLimit) break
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
      const pressure = takePressure()
      if (written.changes && pressure !== null)
        db.runSync('INSERT OR REPLACE INTO fix_pressure VALUES(?,?)', t, pressure)
      last = { t, lon, lat, accuracy: accuracy!, altitude }
      count++
      if (written.changes) heard.push({ t, lon, lat, accuracy: accuracy! })
    }
    await quietly(() => follow(heard, since, activity))
    if (count >= recordingLimit) {
      pause('This recording is full. Save it, then start another.')
      await stopRoute()
    }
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

export type RecordingChoice = { activity?: RecordingActivity; policy?: FixPolicyId; walk?: RecordedRoute } & WalkChoice

/** Starts a recording, or resumes the paused one; a recording keeps the activity and fix policy it started with. */
export async function startRoute(resume = false, choice: RecordingChoice = {}) {
  const previous = progress()
  if ((resume ? !previous?.stopped || previous.count >= recordingLimit : !!previous) || (await registered()))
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
    if (!previous)
      db.runSync(
        'INSERT OR REPLACE INTO walk VALUES(1,?,?,?)',
        choice.walk ? JSON.stringify(choice.walk) : null,
        JSON.stringify({ alerts: choice.alerts, units: choice.units } satisfies WalkChoice),
        JSON.stringify(startWalk()),
      )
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
        notificationBody:
          choice.walk?.library || previous?.walk?.library
            ? 'Open Trails or Measurements to stop and save.'
            : 'Open Measurements to stop and save the route.',
        killServiceOnDestroy: true,
      },
    })
  } catch (e) {
    pause(String(e))
    throw e
  }
  startPressure()
  await quietly(keepTurnBack)
}
export async function clearRoute() {
  await stopRoute()
  held = undefined
  database().execSync(
    'BEGIN IMMEDIATE; DELETE FROM fixes; DELETE FROM fix_extra; DELETE FROM fix_pressure; DELETE FROM segments; DELETE FROM route; DELETE FROM route_options; DELETE FROM walk; COMMIT',
  )
}
export async function finishRoute() {
  await stopRoute()
  const recording = progress()
  if (!recording?.tracks.length || !recording.tracks.every(validSurvey))
    throw Error('A track needs two accurate fixes in the same recording segment. Your journal is still available.')
  return recording.tracks
}

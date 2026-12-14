import { trackSummary, type TrackSample as Sample, type RecordingSpan } from '@/lib/fieldNotes/track'
import * as Location from 'expo-location'
import * as Tasks from 'expo-task-manager'
import { randomUUID } from 'expo-crypto'
import { openDatabaseSync, type SQLiteDatabase } from 'expo-sqlite'
import { acceptsFix, pointLimit, validSurvey, type Survey } from '../field/survey'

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
    journal = db
  }
  return journal
}
type Row = { id: string; started: number; stopped: number; problem: string | null }
const route = () => database().getFirstSync<Row>('SELECT * FROM route')
function samples() {
  return database().getAllSync<Sample>('SELECT * FROM fixes ORDER BY t')
}
function spans() {
  return database().getAllSync<RecordingSpan>('SELECT * FROM segments ORDER BY started')
}
function tracks(id: string, legs: Sample[][]): Survey[] {
  return legs.map((rows, i) => ({
    kind: 'track',
    id: i === 0 ? id : id + '-' + rows[0].t,
    title: 'Background GPS track' + (legs.length > 1 ? ' · ' + (i + 1) : ''),
    at: new Date(rows[0].t).toISOString(),
    points: rows.map((v) => [v.lon, v.lat]),
    fixes: rows.map((v) => ({
      time: new Date(v.t).toISOString(),
      accuracyM: v.accuracy,
      elevationM: v.altitude ?? undefined,
    })),
  }))
}
export function progress() {
  const current = route()
  if (!current) return null
  const rows = samples()
  const { legs, ...stats } = trackSummary(rows, spans(), Date.now())
  return { ...current, count: rows.length, ...stats, tracks: tracks(current.id, legs) }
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
    for (const p of data.locations) {
      const { longitude: lon, latitude: lat, accuracy, altitude } = p.coords
      const t = Math.round(p.timestamp)
      if (
        t < (last ? last.t + 1 : since) ||
        !acceptsFix(last ? [[last.lon, last.lat]] : [], { lon, lat, accuracyM: accuracy, at: t }, Date.now())
      )
        continue
      if (count >= pointLimit) break
      db.runSync(
        'INSERT OR IGNORE INTO fixes SELECT ?,?,?,?,? FROM route WHERE id=? AND stopped=0 AND EXISTS (SELECT 1 FROM segments WHERE started=? AND ended IS NULL)',
        t,
        lon,
        lat,
        accuracy,
        altitude,
        current.id,
        since,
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
export async function startRoute(resume = false) {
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
  db.withTransactionSync(() => {
    if (previous) {
      if (started <= (previous.last?.t ?? previous.started)) throw Error('Check the device clock before resuming.')
      db.runSync('UPDATE route SET stopped=0,problem=NULL WHERE id=?', previous.id)
    } else db.runSync('INSERT INTO route VALUES(1,?,?,0,NULL)', randomUUID(), started)
    db.runSync('INSERT INTO segments VALUES(?,NULL)', started)
  })
  try {
    await Location.startLocationUpdatesAsync(name, {
      accuracy: Location.Accuracy.High,
      timeInterval: 3000,
      distanceInterval: 5,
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
  database().execSync('BEGIN IMMEDIATE; DELETE FROM fixes; DELETE FROM segments; DELETE FROM route; COMMIT')
}
export async function finishRoute() {
  await stopRoute()
  const recording = progress()
  if (!recording?.tracks.length || !recording.tracks.every(validSurvey))
    throw Error('A track needs two accurate fixes in the same recording segment. Your journal is still available.')
  return recording.tracks
}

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
    journal = db
  }
  return journal
}
type Row = { id: string; started: number; stopped: number; problem: string | null }
type Sample = { t: number; lon: number; lat: number; accuracy: number; altitude: number | null }
const route = () => database().getFirstSync<Row>('SELECT * FROM route')
export function progress() {
  const current = route()
  if (!current) return null
  return { ...current, count: database().getFirstSync<{ n: number }>('SELECT count(*) AS n FROM fixes')!.n }
}
function pause(problem?: string) {
  database().runSync('UPDATE route SET stopped=1,problem=?', problem ?? null)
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
    const current = progress()
    if (!current || current.stopped) return
    // Core Location reports a transient locationUnknown while reacquiring a fix.
    if (error && /kCLErrorDomain Code=0\b/.test(error.message)) return
    if (error) throw Error(error.message)
    const db = database()
    let last = db.getFirstSync<Sample>('SELECT * FROM fixes ORDER BY t DESC LIMIT 1')
    let count = current.count
    for (const p of data.locations) {
      const { longitude: lon, latitude: lat, accuracy, altitude } = p.coords
      const t = Math.round(p.timestamp)
      if (
        t < (last ? last.t + 1 : current.started) ||
        !acceptsFix(last ? [[last.lon, last.lat]] : [], { lon, lat, accuracyM: accuracy, at: t }, Date.now())
      )
        continue
      if (count >= pointLimit) break
      db.runSync(
        'INSERT OR IGNORE INTO fixes SELECT ?,?,?,?,? FROM route WHERE id=? AND stopped=0',
        t,
        lon,
        lat,
        accuracy,
        altitude,
        current.id,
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
export async function startRoute() {
  if (route() || (await registered())) throw Error('Finish the previous track first.')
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
  database().runSync('INSERT INTO route VALUES(1,?,?,0,NULL)', randomUUID(), Date.now())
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
  database().execSync('BEGIN IMMEDIATE; DELETE FROM fixes; DELETE FROM route; COMMIT')
}
export async function finishRoute() {
  await stopRoute()
  const current = route()
  if (!current) throw Error('No track to save.')
  const rows = database().getAllSync<Sample>('SELECT * FROM fixes ORDER BY t')
  const survey: Survey = {
    kind: 'track',
    id: current.id,
    title: 'Background GPS track',
    at: new Date(current.started).toISOString(),
    points: rows.map((v) => [v.lon, v.lat]),
    fixes: rows.map((v) => ({
      time: new Date(v.t).toISOString(),
      accuracyM: v.accuracy,
      elevationM: v.altitude ?? undefined,
    })),
  }
  if (!validSurvey(survey))
    throw Error(
      'A track needs two different accurate fixes. The stopped track is still available for review or discard.',
    )
  return survey
}

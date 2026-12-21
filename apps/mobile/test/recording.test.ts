import { DatabaseSync, type SQLInputValue } from 'node:sqlite'
import { afterEach, beforeEach, expect, it, vi } from 'vitest'
import { trackSummary } from '@/lib/fieldNotes/track'

const sqlite = new DatabaseSync(':memory:')
let running = false
let requested: Record<string, unknown> | undefined
type Reading = {
  timestamp: number
  coords: {
    longitude: number
    latitude: number
    accuracy: number
    altitude: number | null
    altitudeAccuracy?: number | null
    speed?: number | null
  }
}
let task: (event: { data: { locations: Reading[] } }) => Promise<void>
vi.mock('expo-crypto', () => ({ randomUUID: () => 'test-route' }))
vi.mock('expo-task-manager', () => ({
  defineTask: (_name: string, fn: typeof task) => {
    task = fn
  },
}))
vi.mock('expo-location', () => ({
  Accuracy: { Balanced: 3, High: 4, Highest: 5, BestForNavigation: 6 },
  hasStartedLocationUpdatesAsync: async () => running,
  requestForegroundPermissionsAsync: async () => ({ granted: true }),
  requestBackgroundPermissionsAsync: async () => ({ granted: true }),
  startLocationUpdatesAsync: async (_name: string, options: Record<string, unknown>) => {
    requested = options
    running = true
  },
  stopLocationUpdatesAsync: async () => {
    running = false
  },
}))
vi.mock('expo-sqlite', () => ({
  openDatabaseSync: () => ({
    execSync: (sql: string) => sqlite.exec(sql),
    runSync: (sql: string, ...values: SQLInputValue[]) => sqlite.prepare(sql).run(...values),
    getFirstSync: (sql: string) => sqlite.prepare(sql).get() ?? null,
    getAllSync: (sql: string) => sqlite.prepare(sql).all(),
    withTransactionSync: (job: () => void) => {
      sqlite.exec('BEGIN')
      try {
        job()
        sqlite.exec('COMMIT')
      } catch (e) {
        sqlite.exec('ROLLBACK')
        throw e
      }
    },
  }),
}))

const start = Date.parse('2026-12-03T12:00:00Z')
beforeEach(() => {
  vi.useFakeTimers()
  vi.setSystemTime(start)
  vi.resetModules()
  running = false
  requested = undefined
  sqlite.exec(
    'DROP TABLE IF EXISTS route; DROP TABLE IF EXISTS fixes; DROP TABLE IF EXISTS segments; DROP TABLE IF EXISTS fix_extra; DROP TABLE IF EXISTS route_options',
  )
})
afterEach(() => vi.useRealTimers())

async function feed(seconds: number, x: number, accuracy = 3) {
  const timestamp = start + seconds * 1000
  vi.setSystemTime(timestamp)
  await task({ data: { locations: [{ timestamp, coords: { longitude: x, latitude: 52, accuracy, altitude: null } }] } })
}
it('resumes an interrupted SQLite journal after reopening and saves separate sections without a false connecting line', async () => {
  const first = await import('../src/location/background')
  await first.startRoute()
  await feed(1, 1)
  await feed(2, 2, 100)
  await feed(5, 1.001)
  expect(first.progress()?.count).toBe(2)
  running = false
  vi.resetModules()
  const second = await import('../src/location/background')
  vi.setSystemTime(start + 60000)
  second.recoverInterrupted()
  expect(second.progress()).toMatchObject({ count: 2, stopped: 1, duration: '00:00:05' })
  await second.startRoute(true)
  await feed(61, 20)
  await feed(65, 20.001)
  await second.stopRoute()
  expect(running).toBe(false)
  await feed(90, 30)
  const state = second.progress()!
  expect(state.count).toBe(4)
  expect(state.duration).toEqual('00:00:10')
  expect(state.km).toBeCloseTo(0.137, 2)
  const tracks = await second.finishRoute()
  expect(tracks.map((s) => s.points)).toEqual([
    [
      [1, 52],
      [1.001, 52],
    ],
    [
      [20, 52],
      [20.001, 52],
    ],
  ])
  expect(tracks[0].id).not.toBe(tracks[1].id)
  expect(second.progress()?.count).toBe(4)
  await second.clearRoute()
  expect(second.progress()).toBeNull()
})
it('migrates the original two-table journal without starting the GPS or dropping isolated fixes', async () => {
  sqlite.exec(`CREATE TABLE route(singleton INTEGER PRIMARY KEY,id TEXT,started INTEGER,stopped INTEGER,problem TEXT);
 CREATE TABLE fixes(t INTEGER PRIMARY KEY,lon REAL,lat REAL,accuracy REAL,altitude REAL);
 INSERT INTO route VALUES(1,'old',10,1,NULL); INSERT INTO fixes VALUES(20,1,52,2,NULL)`)
  const { finishRoute, progress } = await import('../src/location/background')
  expect(progress()).toMatchObject({ count: 1, isolated: 1, stopped: 1 })
  await expect(finishRoute()).rejects.toThrow(/two accurate fixes/)
  expect(progress()?.last?.accuracy).toBe(2)
  expect(running).toBe(false)
  expect(trackSummary([], [], 1).duration).toBe('00:00:00')
})

it('asks the phone for fixes as before when no policy is chosen', async () => {
  const { startRoute, progress } = await import('../src/location/background')
  await startRoute()
  expect(requested).toMatchObject({ accuracy: 4, timeInterval: 3000, distanceInterval: 5 })
  expect(progress()).toMatchObject({ activity: undefined, policy: { id: 'default' } })
})
it('records the activity, fix policy, vertical accuracy and speed in side tables an older build ignores', async () => {
  const { startRoute, progress, finishRoute, clearRoute, stopRoute } = await import('../src/location/background')
  await startRoute(false, { activity: 'ski-tour', policy: 'battery' })
  expect(requested).toMatchObject({ accuracy: 4, timeInterval: 10000, distanceInterval: 15 })
  const at = (seconds: number, x: number, accuracy = 8) => {
    const timestamp = start + seconds * 1000
    vi.setSystemTime(timestamp)
    return task({
      data: {
        locations: [
          {
            timestamp,
            coords: { longitude: x, latitude: 52, accuracy, altitude: 900, altitudeAccuracy: 6, speed: 1.4 },
          },
        ],
      },
    })
  }
  await at(1, 1)
  await at(11, 1.0001) // about 7 m: under the battery policy's 15 m step
  await at(21, 1.0003)
  await at(31, 1.0005, 45) // worse than the battery policy's 40 m
  const state = progress()!
  expect(state.count).toBe(2)
  expect(state.activity).toBe('ski-tour')
  expect(state.policy.id).toBe('battery')
  expect(state.samples[1]).toMatchObject({ altitude: 900, altitudeAccuracy: 6, speed: 1.4 })
  // An older build still writes its fixes by position after the migration; its rows read with no extras.
  sqlite.exec('INSERT INTO fixes VALUES(999999999999999,1,52,3,NULL)')
  expect(progress()!.samples.at(-1)).toMatchObject({ altitudeAccuracy: null, speed: null })
  sqlite.exec('DELETE FROM fixes WHERE t=999999999999999')
  await stopRoute()
  // Resuming keeps the policy the recording started with.
  await startRoute(true, { policy: 'precise' })
  expect(requested).toMatchObject({ timeInterval: 10000 })
  const tracks = await finishRoute()
  expect(tracks[0].activity).toBe('ski-tour')
  await clearRoute()
  expect(sqlite.prepare('SELECT count(*) AS n FROM fix_extra').get()).toEqual({ n: 0 })
  expect(sqlite.prepare('SELECT count(*) AS n FROM route_options').get()).toEqual({ n: 0 })
})
it('saves no height for a fix Core Location marks as having none (negative vertical accuracy)', async () => {
  const { startRoute, finishRoute } = await import('../src/location/background')
  const { validAltitude } = await import('../src/location/useLocation')
  await startRoute()
  const at = (seconds: number, x: number, altitude: number, altitudeAccuracy: number) => {
    const timestamp = start + seconds * 1000
    vi.setSystemTime(timestamp)
    return task({
      data: {
        locations: [{ timestamp, coords: { longitude: x, latitude: 52, accuracy: 5, altitude, altitudeAccuracy } }],
      },
    })
  }
  await at(1, 1, 0, -1)
  await at(11, 1.0003, 0, -1)
  await at(21, 1.0006, 640, 8)
  const [track] = await finishRoute()
  expect(track.fixes!.map((f) => f.elevationM)).toEqual([undefined, undefined, 640])
  expect([validAltitude(0, -1), validAltitude(0, 4), validAltitude(null, 4), validAltitude(12, null)]).toEqual([
    undefined,
    0,
    undefined,
    12,
  ])
})
it("keeps the GPS when the person declines Android's request to improve location accuracy", async () => {
  const { declinedSettings } = await import('../src/location/useLocation')
  const declined = Object.assign(Error('Location request failed due to unsatisfied device settings'), {
    code: 'ERR_LOCATION_SETTINGS_UNSATISFIED',
  })
  const refused = Object.assign(Error('Not authorized to use location services'), {
    code: 'ERR_LOCATION_UNAUTHORIZED',
  })
  expect([declinedSettings(declined), declinedSettings(refused), declinedSettings(undefined)]).toEqual([
    true,
    false,
    false,
  ])
})

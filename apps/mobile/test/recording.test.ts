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
type Request = {
  identifier?: string
  content: { title: string; body: string }
  trigger: { seconds?: number; channelId: string }
}
const phone = vi.hoisted(() => ({ told: [] as string[], waiting: new Map<string, unknown>(), broken: false }))
vi.mock('expo-notifications', () => ({
  AndroidImportance: { HIGH: 6 },
  SchedulableTriggerInputTypes: { TIME_INTERVAL: 'timeInterval' },
  setNotificationHandler: () => {},
  scheduleNotificationAsync: async (request: Request) => {
    if (phone.broken) throw Error('Notifications unavailable')
    if (request.trigger.seconds) phone.waiting.set(request.identifier!, request.trigger.seconds)
    else phone.told.push(request.content.title + ': ' + request.content.body)
  },
  getAllScheduledNotificationsAsync: async () => [...phone.waiting.keys()].map((identifier) => ({ identifier })),
  cancelScheduledNotificationAsync: async (id: string) => void phone.waiting.delete(id),
}))
vi.mock('expo-crypto', () => ({ randomUUID: () => 'test-route' }))
const barometer = vi.hoisted(() => ({
  present: false,
  heard: undefined as ((r: { pressure: number }) => void) | undefined,
}))
vi.mock('expo', () => ({
  requireOptionalNativeModule: (id: string) =>
    id === 'ExpoBarometer' && barometer.present
      ? {
          isAvailableAsync: async () => true,
          setUpdateInterval: () => {},
          addListener: (_event: string, heard: typeof barometer.heard) => {
            barometer.heard = heard
            return { remove: () => (barometer.heard = undefined) }
          },
        }
      : null,
}))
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
    getAllSync: (sql: string, ...values: SQLInputValue[]) => sqlite.prepare(sql).all(...values),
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
    'DROP TABLE IF EXISTS route; DROP TABLE IF EXISTS fixes; DROP TABLE IF EXISTS segments; DROP TABLE IF EXISTS fix_extra; DROP TABLE IF EXISTS fix_pressure; DROP TABLE IF EXISTS route_options; DROP TABLE IF EXISTS walk',
  )
  phone.told.length = 0
  phone.waiting.clear()
  phone.broken = false
  barometer.present = false
  barometer.heard = undefined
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

// 52° N: 0.001° of longitude is about 68.5 m, walked here in 50 s.
const walkTo = async (from: number, to: number, second: number) => {
  for (let x = from; x <= to; x += 0.0002) await feed((second += 10), x)
  return second
}

it('buzzes for a fork once on a planned walk, also after the app restarts', async () => {
  const path: [number, number][] = [
    [1, 52],
    [1.003, 52],
    [1.01, 52],
  ]
  const forks = [{ point: path[1], along: 205.5, turn: 'left' as const, name: 'Ridge' }]
  const walk = { kind: 'route' as const, name: '690 m', path, forks }
  const first = await import('../src/location/background')
  await first.startRoute(false, { activity: 'hike', walk })
  expect(first.progress()?.walk).toEqual({ kind: 'route', name: '690 m' })
  let second = await walkTo(1, 1.0024, 0)
  expect(phone.told).toEqual(['Fork in 40 m: Go left on Ridge.'])
  vi.resetModules()
  const again = await import('../src/location/background')
  second = await walkTo(1.0026, 1.0068, second)
  expect(phone.told).toHaveLength(2)
  expect(phone.told[1]).toMatch(/^Halfway: .* to go\.$/)
  expect(phone.waiting.size).toBe(0)
  await again.finishRoute()
  await again.clearRoute()
  expect(sqlite.prepare('SELECT count(*) AS n FROM walk').get()).toEqual({ n: 0 })
})

it('has the phone hold the turn-back alert, moves it over a pause, and never gives it twice', async () => {
  const { startRoute, stopRoute, chooseWalkAlerts } = await import('../src/location/background')
  await startRoute(false, { alerts: { turnBack: 15 } })
  expect([...phone.waiting.values()]).toEqual([930])
  await feed(300, 1)
  await stopRoute()
  expect(phone.waiting.size).toBe(0)
  vi.setSystemTime(start + 1000_000)
  await startRoute(true)
  expect([...phone.waiting.values()]).toEqual([630])
  await feed(1500, 1.001)
  expect(phone.told).toEqual([])
  await feed(1601, 1.002)
  expect(phone.told).toEqual([expect.stringMatching(/^Time to turn back: 15 minutes out/)])
  expect(phone.waiting.size).toBe(0)
  await feed(1700, 1.003)
  expect(phone.told).toHaveLength(1)

  // The phone's own alert went off while standing still: the next fix keeps quiet.
  await stopRoute()
  const { clearRoute } = await import('../src/location/background')
  await clearRoute()
  phone.told.length = 0
  vi.setSystemTime(start)
  await startRoute(false, { alerts: { turnBack: 15 } })
  phone.waiting.clear()
  await feed(960, 1)
  expect(phone.told).toEqual([])
  await chooseWalkAlerts({ alerts: { turnBack: 30 } })
  expect(phone.waiting.size).toBe(0)
})

it('applies a changed choice to the running recording and keeps recording when an alert fails', async () => {
  const warned = vi.spyOn(console, 'warn').mockImplementation(() => {})
  const { startRoute, chooseWalkAlerts, progress } = await import('../src/location/background')
  await startRoute()
  await chooseWalkAlerts({ alerts: { split: true }, units: 'metric' })
  await walkTo(1, 1.0148, 0)
  expect(phone.told).toEqual([expect.stringMatching(/^1 km: 12:\d\d in all\.$/)])
  phone.broken = true
  await walkTo(1.015, 1.0296, 760)
  expect(warned).toHaveBeenCalled()
  expect(progress()).toMatchObject({ stopped: 0, problem: null })
  expect(progress()!.count).toBeGreaterThan(140)
  warned.mockRestore()
})

it('records past one track’s limit and saves the leg in parts that meet', async () => {
  const { startRoute, progress, stopRoute, finishRoute } = await import('../src/location/background')
  await startRoute()
  await feed(1, 1)
  expect(progress()?.count).toBe(1)
  // Written straight into the journal: 6,999 more fixes five seconds and about seven metres apart.
  const insert = sqlite.prepare('INSERT INTO fixes VALUES(?,?,?,?,?)')
  sqlite.exec('BEGIN')
  for (let i = 1; i < 7000; i++) insert.run(start + 1000 + i * 5000, 1 + i * 1e-4, 52, 3, null)
  sqlite.exec('COMMIT')
  vi.setSystemTime(start + 1000 + 7000 * 5000)
  // Past 5,000 the old recording stopped here; this one still takes a fix.
  await feed(1 + 7000 * 5, 1 + 7000 * 1e-4)
  expect(progress()).toMatchObject({ count: 7001, stopped: 0 })
  await stopRoute()
  const tracks = await finishRoute()
  expect(tracks.map((t) => t.points.length)).toEqual([5000, 2002])
  expect(tracks[1].points[0]).toEqual(tracks[0].points.at(-1))
  expect(new Set(tracks.map((t) => t.id)).size).toBe(2)
})

it('pauses a full recording and says so instead of losing it', async () => {
  const { startRoute, progress } = await import('../src/location/background')
  await startRoute()
  sqlite.exec(`WITH RECURSIVE n(i) AS (SELECT 0 UNION ALL SELECT i+1 FROM n WHERE i<49998)
    INSERT INTO fixes SELECT ${start}+i,1,52,3,NULL FROM n`)
  await feed(100, 1.01)
  expect(progress()).toMatchObject({ count: 50_000, stopped: 1, problem: expect.stringContaining('full') })
  expect(running).toBe(false)
  await expect(startRoute(true)).rejects.toThrow()
})

it('keeps the air pressure at each fix and takes the climb from it', async () => {
  barometer.present = true
  const { startRoute, progress, finishRoute, clearRoute } = await import('../src/location/background')
  await startRoute()
  await vi.waitFor(() => expect(barometer.heard).toBeDefined())
  for (let i = 1; i <= 12; i++) {
    const timestamp = start + i * 5000
    vi.setSystemTime(timestamp)
    barometer.heard!({ pressure: 940 - i * 0.6 })
    barometer.heard!({ pressure: NaN })
    await task({
      data: {
        locations: [
          {
            timestamp,
            coords: { longitude: 1 + i * 1e-3, latitude: 52, accuracy: 3, altitude: 600 + i * 5, altitudeAccuracy: 5 },
          },
        ],
      },
    })
  }
  const now = progress()!
  expect(now.barometric).toBe(true)
  const heights = now.samples.map((s) => s.altitude!)
  expect(heights.at(-1)! - heights[0]).toBeGreaterThan(50)
  expect(heights.every((h, i) => !i || h > heights[i - 1])).toBe(true)
  const [track] = await finishRoute()
  expect(track.barometric).toBe(true)
  expect(barometer.heard).toBeUndefined()
  await clearRoute()
  expect(sqlite.prepare('SELECT count(*) AS n FROM fix_pressure').get()).toEqual({ n: 0 })
})

it('keeps a saved hike and off-route state through locked-screen batches, restart and resume', async () => {
  const recorder = await import('../src/location/background')
  const library = { id: 'hike-a', hash: 'original' }
  await recorder.startRoute(false, {
    activity: 'hike',
    walk: {
      kind: 'route',
      name: 'Saved route',
      path: [
        [1, 52],
        [1, 52.02],
      ],
      forks: [],
      library,
    },
  })
  expect(requested).toMatchObject({
    showsBackgroundLocationIndicator: true,
    pausesUpdatesAutomatically: false,
    foregroundService: { killServiceOnDestroy: true },
  })
  await feed(1, 1)
  await feed(71, 1.002)
  expect(recorder.progress()?.navigation?.warning).toBe(false)
  await feed(85, 1.0025)
  expect(recorder.progress()?.navigation?.warning).toBe(true)
  expect(phone.told.filter((s) => s.startsWith('Off route'))).toHaveLength(1)
  vi.resetModules()
  const again = await import('../src/location/background')
  expect(again.progress()?.walk?.library).toEqual(library)
  await feed(100, 1.003)
  expect(phone.told.filter((s) => s.startsWith('Off route'))).toHaveLength(1)
  await again.stopRoute()
  await feed(120, 1.0035)
  expect(again.progress()?.count).toBe(4)
  await again.startRoute(true)
  await feed(140, 1.001)
  await feed(165, 1)
  expect(again.progress()?.navigation?.warning).toBe(false)
  expect((await again.finishRoute()).length).toBe(2)
  await again.clearRoute()
  expect(again.progress()).toBeNull()
})

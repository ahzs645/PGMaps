import { afterEach, expect, it, vi } from 'vitest'
import { gfsAtmosphereReason, loadGfsAtmosphere, matchesGfsAtmosphere } from './gfsAtmosphere'
import { nativeRun } from './native'
import {
  GFS_ATMOSPHERE_LEVELS,
  GFS_ATMOSPHERE_PROVIDER,
  GFS_STEPS,
  HOUR,
  nativeRequest,
  type GfsAtmosphereRequest,
} from './nativeGrid'
import { GFS_SOURCE, type ForecastAtmosphere } from './types'

const bounds = { west: -123.5, east: -123, south: 52, north: 52.5 }
const request = nativeRequest(bounds, 700, Date.UTC(2024, 10, 19, 8))
const field = (value: number) => new Float32Array(4).fill(value)
const run = nativeRun(
  request,
  Array.from({ length: GFS_STEPS }, (_, i) => ({
    pressure: field(1000 + i),
    u: field(2),
    v: field(3),
    ranges: {},
  })),
)
const profile: ForecastAtmosphere = {
  grid: request.grid,
  time: run.times[1],
  issuedAt: request.issued,
  provider: GFS_ATMOSPHERE_PROVIDER,
  sourceUrl: GFS_SOURCE,
  terrain: field(300),
  surfacePressure: field(965),
  pressure: field(1001),
  temperature: field(0),
  humidity: field(84),
  u: field(-3),
  v: field(5),
  levels: GFS_ATMOSPHERE_LEVELS.map((level) => ({
    level,
    height: field((1000 - level) * 10),
    humidity: field(70),
    u: field(2),
    v: field(3),
  })),
}

afterEach(() => {
  vi.unstubAllGlobals()
  vi.useRealTimers()
})

it('only accepts a matching native model, cycle, lead and all four half-degree bounds', async () => {
  expect(gfsAtmosphereReason(run)).toBeUndefined()
  expect(gfsAtmosphereReason({ ...run, model: 'hrdps_native' })).toMatch(/GFS/)
  expect(gfsAtmosphereReason({ ...run, issuedAt: undefined })).toMatch(/cycle/)
  expect(gfsAtmosphereReason({ ...run, times: run.times.map((t) => t + HOUR) })).toMatch(/cycle/)
  const moved = { ...run, grid: { ...run.grid, west: -121, east: -120.5 } }
  expect(matchesGfsAtmosphere(run, 1, profile)).toBe(true)
  expect(matchesGfsAtmosphere(run, 2, profile)).toBe(false)
  expect(matchesGfsAtmosphere(moved, 1, profile)).toBe(false)
  expect(matchesGfsAtmosphere(run, 1, { ...profile, issuedAt: profile.issuedAt - 6 * HOUR })).toBe(false)
  expect(matchesGfsAtmosphere(run, 1, { ...profile, provider: 'ECCC HRDPS' })).toBe(false)

  const Worker = vi.fn()
  vi.stubGlobal('Worker', Worker)
  const world = { west: -180, east: 180, south: -85, north: 85, width: 721, height: 341 }
  await expect(loadGfsAtmosphere({ ...run, grid: world }, 1)).rejects.toThrow(/40,000/)
  await expect(loadGfsAtmosphere({ ...run, grid: { ...run.grid, east: -122.9 } }, 1)).rejects.toThrow(/regular/)
  await expect(loadGfsAtmosphere(moved, 1)).rejects.toThrow(/surface fields/)
  await expect(loadGfsAtmosphere(run, 1.5)).rejects.toThrow(RangeError)
  await expect(loadGfsAtmosphere(run, 10)).rejects.toThrow(RangeError)
  expect(Worker).not.toHaveBeenCalled()
})

it('retains the loaded cycle and pressure across rollovers and discards a mistimed reply', async () => {
  vi.useFakeTimers()
  vi.setSystemTime(Date.UTC(2024, 10, 20, 18))
  expect(run.issuedAt).toBe(Date.UTC(2024, 10, 19))
  const jobs: GfsAtmosphereRequest[] = []
  vi.stubGlobal(
    'Worker',
    class {
      onmessage!: (message: unknown) => void
      postMessage(job: GfsAtmosphereRequest) {
        jobs.push(job)
        this.onmessage({ data: { profile } })
      }
      terminate() {}
    },
  )
  const frame = await loadGfsAtmosphere(run, 1)
  expect(jobs).toEqual([{ grid: run.grid, issued: request.issued, lead: 9 }])
  expect(frame.pressure).toBe(run.frame(1).fields.pressure)
  await expect(loadGfsAtmosphere(run, 2)).rejects.toThrow(/does not match/)
})

it('terminates a stuck or cancelled 3D request without disturbing the base map', async () => {
  vi.useFakeTimers()
  const terminate = vi.fn()
  vi.stubGlobal(
    'Worker',
    class {
      terminate = terminate
      postMessage() {}
    },
  )
  const controller = new AbortController()
  const cancelled = loadGfsAtmosphere(run, 1, controller.signal)
  controller.abort()
  await expect(cancelled).rejects.toMatchObject({ name: 'AbortError' })
  const pending = loadGfsAtmosphere(run, 1)
  vi.advanceTimersByTime(90_000)
  await expect(pending).rejects.toThrow(/too long/)
  expect(terminate).toHaveBeenCalledTimes(2)
  expect(vi.getTimerCount()).toBe(0)
  expect(run.frame(1).fields.pressure[0]).toBe(1001)
})

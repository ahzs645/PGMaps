import { replayPath } from '../testing/replayPath'
import { replayUrl } from '../replays'
import { readFileSync } from 'node:fs'
import { gunzipSync } from 'node:zlib'
import { expect, it, vi } from 'vitest'
import { TROPICAL_REPLAY_TIMES } from '../hazards/milton'
import { loadMiltonWind, MILTON_GFS_CYCLE, MILTON_GFS_GRID, parseMiltonWind, sampleMiltonWind } from './milton'

const path = 'gfs-milton-20241008.json.gz'
const bytes = readFileSync(replayPath(path))

function archive() {
  return JSON.parse(gunzipSync(bytes).toString())
}

it('loads one local archive on demand and uses only exact Milton forecast times', async () => {
  const fetcher = vi.fn(async () => new Response(Uint8Array.from(bytes)))
  vi.stubGlobal('fetch', fetcher)
  try {
    const abort = new AbortController()
    const cancelled = loadMiltonWind(abort.signal)
    abort.abort()
    await expect(cancelled).rejects.toMatchObject({ name: 'AbortError' })
    expect(fetcher).not.toHaveBeenCalled()
    const run = await loadMiltonWind()
    expect(await loadMiltonWind()).toBe(run)
    expect(fetcher).toHaveBeenCalledTimes(1)
    expect(fetcher).toHaveBeenCalledWith(replayUrl(path), undefined)
    expect(run.times).toEqual(TROPICAL_REPLAY_TIMES)
    expect(run.times).toHaveLength(9)
    expect(run.frame(null)).toBeNull()
    expect(run.frame(MILTON_GFS_CYCLE)).toBeNull()
    expect(run.frame(run.times[1] - 1)).toBeNull()
    expect(run.frame(run.times[8] + 1)).toBeNull()
    for (const time of run.times) {
      const frame = run.frame(time)!
      expect(frame.time).toBe(time)
      expect(frame.grid).toEqual({ west: -145, east: -10, south: -5, north: 35, width: 136, height: 41 })
      expect(frame.u.filter(Number.isFinite)).toHaveLength(4540)
      expect(frame.v.filter(Number.isFinite)).toHaveLength(4540)
      expect(frame.convergence.filter(Number.isFinite)).toHaveLength(4270)
    }
  } finally {
    vi.unstubAllGlobals()
  }
})

it('matches native NOAA 10 m winds and independently computed marine convergence, including boundary nodes', () => {
  const run = parseMiltonWind(archive())
  const early = run.frame(run.times[0])!
  const point = sampleMiltonWind(early, -29, 6)!
  expect(point.u).toBeCloseTo(-4.1)
  expect(point.v).toBeCloseTo(-0.74)
  expect(point.speedKmh).toBeCloseTo(14.9985)
  expect(point.directionFrom).toBeCloseTo(79.769)
  expect(point.convergence).toBeCloseTo(1.295094, 5)
  expect(sampleMiltonWind(run.frame(run.times[6])!, -29, 6)?.convergence).toBeCloseTo(0.791935, 5)
  expect(sampleMiltonWind(early, -145, 35)?.convergence).toBeCloseTo(1.524981, 5)
  expect(sampleMiltonWind(early, -10, -5)?.convergence).toBeCloseTo(-0.69822, 5)
  expect(sampleMiltonWind(early, -145.1, 35)).toBeNull()
  expect(sampleMiltonWind(early, -101, 19)).toBeNull()
  const coastal = sampleMiltonWind(early, -84, 23)!
  expect(coastal.v).toBeCloseTo(8.46)
  expect(coastal.convergence).toBeNaN()
})

it('preserves opposing flows, calm centres and missing neighbours when calculating derivatives', () => {
  const data = archive()
  const first = data.frames[0]
  // At the equator, adjacent winds of 1 m/s directed toward the centre
  // from all four directions. The meridional term includes cos(latitude).
  const stride = MILTON_GFS_GRID.width + 2
  const i = 36 * stride + 46
  first.u[i] = first.v[i] = 0
  first.u[i - 1] = first.v[i + stride] = 100
  first.u[i + 1] = first.v[i - stride] = -100
  function sample() {
    const run = parseMiltonWind(data)
    return sampleMiltonWind(run.frame(run.times[0])!, -100, 0)!
  }
  const point = sample()
  expect(point.speedKmh).toBe(0)
  expect(point.directionFrom).toBeNaN()
  const rad = Math.PI / 180
  expect(point.convergence).toBeCloseTo((1e5 * (1 + Math.cos(rad))) / (6_371_000 * rad), 6)
  first.u[i - 1] = first.v[i - 1] = null
  expect(sample().convergence).toBeNaN()
})

it('rejects shifted hours, malformed vectors and wrong units', () => {
  const data = archive()
  expect(() => parseMiltonWind({ ...data, unit: 'km/h' })).toThrow(/incompatible/)
  expect(() => parseMiltonWind({ ...data, frames: data.frames.slice(1) })).toThrow(/incompatible/)
  data.frames[0].hour = 6
  expect(() => parseMiltonWind(data)).toThrow(/incompatible/)
  data.frames[0].hour = 3
  data.frames[0].u[0] = 'invalid'
  expect(() => parseMiltonWind(data)).toThrow(/incompatible/)
})

import { afterEach, expect, it, vi } from 'vitest'
import { fetchGfsProfile } from './gfsProfileFetch'
import { decodeGfs, type GfsField, type GfsStep } from './grib'
import { loadForecast } from './load'
import { nativeRun } from './native'
import { fetchNative, fetchNativeField } from './nativeFetch'
import { GFS_ATMOSPHERE_LEVELS, GFS_STEPS, nativeRequest, type NativeJob } from './nativeGrid'
import { BC_REPLAY_BOUNDS, supportedWindLevels, supportsField, WIND_LEVELS, type WindLevel } from './types'

const now = Date.UTC(2024, 10, 19, 8)
const bounds = { west: -0.27, east: 0.22, north: 53, south: 52.6 }
const request = nativeRequest(bounds, 'surface', now)
const size = 217

// A compact two-group WMO 5.3 test vector on the full 720 × 361 grid.
// The first group has signed second differences [0, -1, 1, 0] after two
// placeholders. The second has width zero. From n=3, X(n) = 2n + 49.
function packed(field: GfsField, lead: number, level: GfsStep['level'] = 'surface') {
  const bytes = new Uint8Array(size)
  const v = new DataView(bytes.buffer)
  v.setUint32(0, 0x47524942)
  v.setUint8(7, 2)
  v.setUint32(12, size)
  v.setUint32(size - 4, 0x37373737)
  let start = 16
  const section = (id: number, length: number) => {
    const view = new DataView(bytes.buffer, start, length)
    view.setUint32(0, length)
    view.setUint8(4, id)
    start += length
    return view
  }
  const origin = section(1, 21)
  origin.setUint16(5, 7)
  origin.setUint16(12, 2024)
  origin.setUint8(14, 11)
  origin.setUint8(15, 19)
  const g = section(3, 72)
  g.setUint32(6, 720 * 361)
  g.setUint32(30, 720)
  g.setUint32(34, 361)
  g.setUint32(46, 90_000_000)
  g.setUint32(55, 0x80000000 + 90_000_000)
  g.setUint32(59, 359_500_000)
  g.setUint32(63, 500_000)
  g.setUint32(67, 500_000)
  const p = section(4, 34)
  const isWind = field === 'u' || field === 'v'
  const atLevel =
    isWind || field === 'temperature' || field === 'humidity' || (field === 'height' && level !== 'surface')
  p.setUint8(9, { pressure: 3, surfacePressure: 3, u: 2, v: 2, temperature: 0, humidity: 1, height: 3 }[field])
  p.setUint8(10, { pressure: 1, surfacePressure: 0, u: 2, v: 3, temperature: 0, humidity: 1, height: 5 }[field])
  p.setUint8(17, 1)
  p.setUint32(18, lead)
  p.setUint8(22, atLevel ? (level === 'surface' ? 103 : 100) : field === 'pressure' ? 101 : 1)
  p.setUint32(24, atLevel ? (level === 'surface' ? (isWind ? 10 : 2) : level * 100) : 0)
  const packing = section(5, 49)
  packing.setUint32(5, 720 * 361)
  packing.setUint16(9, 3)
  const height = level === 'surface' ? 500 : (1000 - level) * 10
  packing.setFloat32(
    11,
    { pressure: 100_000, surfacePressure: 82_000, u: -12, v: 6, temperature: 252, humidity: 53, height }[field],
  )
  packing.setUint16(15, 0x8000 + (atLevel ? 13 : 8))
  packing.setUint8(19, 2)
  packing.setUint8(21, 1)
  packing.setUint32(31, 2)
  packing.setUint8(36, 2)
  packing.setUint32(37, 6)
  packing.setUint8(41, 1)
  packing.setUint32(42, 720 * 361 - 6)
  packing.setUint8(47, 2)
  packing.setUint8(48, 2)
  section(6, 6).setUint8(5, 255)
  section(7, 15)
  bytes.set([0, 50, 0, 52, 128, 1, 0x10, 0x80, 0x04, 0x90], 203)
  return bytes
}

afterEach(() => {
  vi.unstubAllGlobals()
  vi.useRealTimers()
})

it('keeps exact half-degree nodes and a single published model cycle across the UTC date boundary', () => {
  expect(request).toEqual({
    issued: Date.UTC(2024, 10, 19),
    firstLead: 6,
    level: 'surface',
    grid: { west: -0.5, east: 0.5, north: 53, south: 52.5, width: 3, height: 2 },
  })
  const previous = nativeRequest(BC_REPLAY_BOUNDS, 500, Date.UTC(2024, 10, 19, 2))
  expect(previous.issued).toBe(Date.UTC(2024, 10, 18, 18))
  expect(previous.grid).toMatchObject({ width: 63, height: 33 })
})

it('decodes signed spatial differences across group boundaries and wraps the 0° source column', () => {
  const step = { ...request, lead: 6 }
  const values = decodeGfs(new DataView(packed('u', 6).buffer), 'u', step)
  const base = 74 * 720
  expect([...values]).toEqual([719, 0, 1, 1439, 720, 721].map((i) => -12 + (2 * (base + i) + 49) / 8192))
  const invalid = packed('u', 6)
  expect(() => decodeGfs(new DataView(invalid.buffer), 'v', step)).toThrow(/unsupported/)
  expect(() => decodeGfs(new DataView(invalid.buffer), 'u', { ...step, lead: 3 })).toThrow(/unsupported/)
  invalid[197] = 0 // Unexpected bitmap
  expect(() => decodeGfs(new DataView(invalid.buffer), 'u', step)).toThrow(/unsupported/)
  expect(() => decodeGfs(new DataView(invalid.buffer, 0, size - 1), 'u', step)).toThrow(/unsupported/)
})

it.each([
  [2023, 23, 19, 0, 0, 0],
  [2024, 10, 50, 0, 0, 0],
  [2024, 11, 18, 24, 0, 0],
  [2024, 11, 18, 23, 60, 0],
  [2024, 11, 18, 23, 59, 60],
])('rejects malformed GRIB cycle %i-%i-%i %i:%i:%i despite UTC rollover', (year, month, day, hour, minute, second) => {
  const bytes = packed('u', 6)
  const view = new DataView(bytes.buffer)
  // Section 1 begins at byte 16. Every invalid date here rolls to the requested 00 UTC run.
  view.setUint16(28, year)
  bytes.set([month, day, hour, minute, second], 30)
  expect(Date.UTC(year, month - 1, day, hour, minute, second)).toBe(request.issued)
  expect(() => decodeGfs(view, 'u', { ...request, lead: 6 })).toThrow(/unsupported/)
})

it('requires the exact requested UTC cycle, including its year and hour', () => {
  const bytes = packed('u', 6)
  const view = new DataView(bytes.buffer)
  bytes[32] = 18
  const step = { ...request, issued: Date.UTC(2024, 10, 19, 18), lead: 6 }
  expect(decodeGfs(view, 'u', step)).toHaveLength(6)
  expect(() => decodeGfs(view, 'u', { ...step, issued: request.issued })).toThrow(/unsupported/)
  expect(() => decodeGfs(view, 'u', { ...step, issued: step.issued + 1 })).toThrow(/unsupported/)
  view.setUint16(28, 2023)
  expect(() => decodeGfs(view, 'u', step)).toThrow(/unsupported/)
})

function index(lead: number, level: WindLevel, n = size) {
  const wind = level === 'surface' ? '10 m above ground' : level + ' mb'
  const height = level === 'surface' ? '2 m above ground' : level + ' mb'
  const names = [
    'PRMSL:mean sea level',
    'PRES:surface',
    'UGRD:' + wind,
    'VGRD:' + wind,
    'TMP:' + height,
    'RH:' + height,
    'GUST:surface',
  ]
  return names.map((name, i) => [i + 1, i * n, 'd=2024111900', name, lead + ' hour fcst', ''].join(':')).join('\n')
}

function mockFetch(level: WindLevel, mode: 'valid' | 'oversize' | 'ignoreRanges' = 'valid') {
  const fetcher = vi.fn(async (url: string, options: RequestInit) => {
    const lead = Number(url.match(/f(\d{3})(?:\.idx)?$/)?.[1])
    if (url.endsWith('.idx')) {
      const data = index(lead, level, mode === 'oversize' ? 600000 : size)
      return new Response(data, { headers: { 'content-length': String(data.length) } })
    }
    const range = new Headers(options.headers).get('range')
    if (mode === 'ignoreRanges') return new Response('', { status: 200 })
    let values
    if (range === 'bytes=0-216') values = packed('pressure', lead)
    if (range === 'bytes=217-433') values = packed('surfacePressure', lead)
    if (range === 'bytes=434-867') values = new Uint8Array([...packed('u', lead, level), ...packed('v', lead, level)])
    if (range === 'bytes=868-1084') values = packed('temperature', lead, level)
    if (range === 'bytes=1085-1301') values = packed('humidity', lead, level)
    if (!values) throw new Error('Unexpected request range')
    return new Response(values, { status: 206, headers: { 'content-length': String(values.length) } })
  })
  vi.stubGlobal('fetch', fetcher)
  return fetcher
}

it('requests only indexed records, masks terrain and keeps unloaded levels distinct', { timeout: 30000 }, async () => {
  const fetcher = mockFetch(925)
  const plan = nativeRequest(bounds, 925, now)
  const run = nativeRun(plan, await fetchNative(plan))
  expect(fetcher).toHaveBeenCalledTimes(40)
  expect(fetcher.mock.calls[0][0]).toContain('/gfs.20241119/00/atmos/gfs.t00z.pgrb2.0p50.f006.idx')
  expect(run.availableFields).toEqual(['pressure', 'wind'])
  expect(supportsField(run, 'humidity')).toBe(true)
  expect(supportsField(run, 'temperature')).toBe(true)
  expect(supportsField(run, 'apparent')).toBe(false)
  expect(supportsField(null, 'temperature', 'gfs_native')).toBe(true)
  expect(supportsField(null, 'precipitation', 'gfs_native')).toBe(false)
  expect(run.availableLevels).toEqual([925])
  expect(supportedWindLevels(run)).toEqual(WIND_LEVELS)
  expect(run.currentIndex).toBe(1)
  expect(run.frame(1).time).toBe(Date.UTC(2024, 10, 19, 9))
  expect(run.frame(9).time).toBe(Date.UTC(2024, 10, 20, 9))
  expect(run.frame(0).level).toBe(925)
  expect(run.frame(0).u.every(Number.isNaN)).toBe(true)
  expect(run.frame(0).fields.pressure[1]).toBeCloseTo((100000 + (2 * 74 * 720 + 49) / 256) / 100)
  expect(run.frame(0).fields.precipitation[1]).toBeNaN()
})

it(
  'loads only the selected 2 m field from existing index offsets and converts K to °C',
  { timeout: 30000 },
  async () => {
    const fetcher = mockFetch('surface')
    const slices = await fetchNative(request)
    expect(fetcher).toHaveBeenCalledTimes(30)
    const temperatures = await fetchNativeField(
      request,
      'temperature',
      slices.map(({ ranges }) => ranges.temperature!),
    )
    expect(fetcher).toHaveBeenCalledTimes(40)
    const humidity = await fetchNativeField(
      request,
      'humidity',
      slices.map(({ ranges }) => ranges.humidity!),
    )
    expect(fetcher).toHaveBeenCalledTimes(50)
    const offset = (2 * 74 * 720 + 49) / 8192
    expect(temperatures[0][1]).toBeCloseTo(252 + offset - 273.15)
    expect(humidity[9][1]).toBeCloseTo(53 + offset)
    const upper = packed('temperature', 6, 250)
    expect(() => decodeGfs(new DataView(upper.buffer), 'temperature', { ...request, lead: 6 })).toThrow(/unsupported/)
  },
)

it('rejects oversized selections before data transfer and refuses a full GRIB response', async () => {
  const fetcher = mockFetch('surface', 'oversize')
  await expect(fetchNative(request)).rejects.toThrow(/14 MiB/)
  const large = Array.from({ length: GFS_STEPS }, () => ({ start: 0, length: 500000 }))
  await expect(fetchNativeField(request, 'humidity', large)).rejects.toThrow(/4 MiB/)
  expect(fetcher).toHaveBeenCalledTimes(10)
  mockFetch('surface', 'ignoreRanges')
  await expect(fetchNative(request)).rejects.toThrow(/byte range/)
})

it('reuses the same 925 hPa mask and keeps loaded fields after a failed humidity fetch', async () => {
  vi.useFakeTimers()
  vi.setSystemTime(now)
  const calls: string[] = []
  let fail = true
  class Reader {
    terminate = vi.fn()
    onmessage!: (message: unknown) => void
    postMessage(job: NativeJob) {
      calls.push(job.field ?? 'base')
      if (job.field) {
        expect(job.spans).toHaveLength(GFS_STEPS)
        if (job.field === 'humidity' && fail) return this.onmessage({ data: { error: 'Failed humidity request' } })
        const values = Array.from({ length: GFS_STEPS }, () =>
          new Float32Array(6).fill(job.field === 'temperature' ? -3 : 84),
        )
        return this.onmessage({ data: { values } })
      }
      const slices = Array.from({ length: GFS_STEPS }, () => ({
        pressure: new Float32Array(6).fill(995),
        u: new Float32Array([NaN, 3, 3, 3, 3, 3]),
        v: new Float32Array([NaN, 4, 4, 4, 4, 4]),
        ranges: { temperature: { start: 868, length: size }, humidity: { start: 1085, length: size } },
      }))
      this.onmessage({ data: { slices } })
    }
  }
  vi.stubGlobal('Worker', Reader)
  const temp = await loadForecast('gfs_native', bounds, undefined, true, 925, 'temperature')
  expect(temp.availableFields).toEqual(['pressure', 'wind', 'temperature'])
  expect(temp.frame(4).fields.temperature[0]).toBeNaN()
  expect(temp.frame(4).fields.temperature[1]).toBe(-3)
  expect(temp.frame(4, 'surface').fields.temperature[1]).toBeNaN()
  expect(temp.frame(4).fields.humidity[1]).toBeNaN()
  const humidity = () => loadForecast('gfs_native', bounds, undefined, false, 925, 'humidity')
  await expect(humidity()).rejects.toThrow('Failed humidity request')
  expect(await loadForecast('gfs_native', bounds, undefined, false, 925)).toBe(temp)
  fail = false
  const both = await humidity()
  expect(both.availableFields).toEqual(['pressure', 'wind', 'temperature', 'humidity'])
  expect(both.frame(4).fields.temperature[1]).toBe(-3)
  expect(both.frame(4).fields.humidity[0]).toBeNaN()
  expect(both.frame(4).fields.humidity[1]).toBe(84)
  expect(await humidity()).toBe(both)
  expect(calls).toEqual(['base', 'temperature', 'humidity', 'humidity'])
})

it('invalidates native cache entries on level changes and terminates an aborted reader', async () => {
  vi.useFakeTimers()
  vi.setSystemTime(now)
  const terminate = vi.fn()
  const selected: WindLevel[] = []
  class Reader {
    terminate = terminate
    onmessage!: (message: unknown) => void
    postMessage({ level }: NativeJob) {
      selected.push(level)
      if (level === 925) return
      const slices = Array.from({ length: GFS_STEPS }, () => ({
        pressure: new Float32Array(6).fill(995),
        u: new Float32Array(6).fill(level === 'surface' ? 3 : 6),
        v: new Float32Array(6).fill(4),
      }))
      this.onmessage({ data: { slices } })
    }
  }
  vi.stubGlobal('Worker', Reader)
  const run = await loadForecast('gfs_native', bounds)
  expect(run.frame(1).fields.wind[0]).toBe(18)
  expect(await loadForecast('gfs_native', bounds)).toBe(run)
  const high = await loadForecast('gfs_native', bounds, undefined, false, 250)
  expect(high.frame(1).u[0]).toBe(6)
  expect(high.frame(1, 'surface').u[0]).toBeNaN()
  const controller = new AbortController()
  const pending = loadForecast('gfs_native', bounds, controller.signal, false, 925)
  await Promise.resolve()
  controller.abort()
  await expect(pending).rejects.toMatchObject({ name: 'AbortError' })
  expect(selected).toEqual(['surface', 250, 925])
  expect(terminate).toHaveBeenCalledTimes(3)
  expect(vi.getTimerCount()).toBe(0)
})

function mockProfile(mode: 'ok' | 'oversized' | 'wrongTime' | 'wrongHeight' | 'ridge' = 'ok') {
  const names: string[] = []
  const fields: Uint8Array[] = []
  const add = (name: string, field: GfsField, level: GfsStep['level'] = 'surface') => {
    names.push(name)
    fields.push(packed(field, 9, mode === 'wrongHeight' && level === 975 ? 925 : level))
  }
  add('PRES:surface', 'surfacePressure')
  add('HGT:surface', 'height')
  // Raise the surface HGT reference so 700 hPa intersects one side of the grid.
  if (mode === 'ridge') new DataView(fields[1].buffer).setFloat32(154, 2595)
  add('TMP:2 m above ground', 'temperature')
  add('RH:2 m above ground', 'humidity')
  add('UGRD:10 m above ground', 'u')
  add('VGRD:10 m above ground', 'v')
  for (const level of GFS_ATMOSPHERE_LEVELS) {
    const suffix = ':' + level + ' mb'
    add('HGT' + suffix, 'height', level)
    add('TMP' + suffix, 'temperature', level)
    add('RH' + suffix, 'humidity', level)
    add('UGRD' + suffix, 'u', level)
    add('VGRD' + suffix, 'v', level)
  }
  names.push('GUST:surface')
  const stride = mode === 'oversized' ? 300000 : size
  const idx = names
    .map((name, i) => {
      const lead = mode === 'wrongTime' && name === 'RH:925 mb' ? 6 : 9
      return [i + 1, i * stride, 'd=2024111900', name, lead + ' hour fcst', ''].join(':')
    })
    .join('\n')
  const requests = { count: 0, active: 0, peak: 0 }
  vi.stubGlobal('fetch', async (url: string, options: RequestInit) => {
    expect(url).toContain('gfs.20241119/00/atmos/gfs.t00z.pgrb2.0p50.f009')
    requests.count++
    requests.peak = Math.max(requests.peak, ++requests.active)
    await Promise.resolve()
    requests.active--
    if (url.endsWith('.idx')) return new Response(idx, { headers: { 'Content-Length': String(idx.length) } })
    const [start, end] = new Headers(options.headers).get('range')!.slice(6).split('-').map(Number)
    const bytes = fields.slice(start / size, (end + 1) / size)
    const body = new Uint8Array(bytes.length * size)
    bytes.forEach((field, i) => body.set(field, i * size))
    return new Response(body, { status: 206, headers: { 'Content-Length': String(body.length) } })
  })
  return requests
}

const profileRequest = { issued: request.issued, grid: request.grid, lead: 9 }

it('groups nine GFS pressure levels and co-timed surface grids in 23 requests, with four in flight', async () => {
  const counts = mockProfile()
  const frame = await fetchGfsProfile(profileRequest)
  expect(counts).toEqual({ count: 23, peak: 4, active: 0 })
  expect(frame.time).toBe(Date.UTC(2024, 10, 19, 9))
  expect(frame.levels.map((p) => p.level)).toEqual([975, 925, 850, 700, 600, 500, 400, 300, 250])
  const value = 2 * 74 * 720 + 49
  expect(frame.terrain[1]).toBeCloseTo(500 + value / 256)
  expect(frame.surfacePressure[1]).toBeCloseTo((82000 + value / 256) / 100)
  expect(frame.temperature[1]).toBeCloseTo(252 + value / 8192 - 273.15)
  expect(frame.humidity[1]).toBeCloseTo(53 + value / 8192)
  // 850 hPa is above the synthetic terrain by height, below it by pressure.
  const hidden = frame.levels[2]
  for (const field of [hidden.height, hidden.humidity, hidden.u, hidden.v]) expect(field[1]).toBeNaN()
  const plane = frame.levels[3]
  expect(plane.height[1]).toBeCloseTo(3000 + value / 8192)
  expect(plane.u[1]).toBeCloseTo(-12 + value / 8192)
  expect(plane.v[1]).toBeCloseTo(6 + value / 8192)
  expect(plane.humidity[1]).toBeCloseTo(53 + value / 8192)
})

it('also masks pressure surfaces that intersect terrain where pressure alone passes', async () => {
  mockProfile('ridge')
  const frame = await fetchGfsProfile(profileRequest)
  const plane = frame.levels[3]
  expect(frame.surfacePressure[0]).toBeGreaterThan(plane.level)
  expect(frame.terrain[0]).toBeGreaterThan(3014)
  for (const field of [plane.height, plane.humidity, plane.u, plane.v]) expect(field[0]).toBeNaN()
  expect(plane.height[1]).toBeGreaterThan(frame.terrain[1])
})

it('checks profile size and lead before downloading, and checks levels inside each response', async () => {
  const oversized = mockProfile('oversized')
  await expect(fetchGfsProfile(profileRequest)).rejects.toThrow(/14 MiB/)
  expect(oversized.count).toBe(1)
  const mixed = mockProfile('wrongTime')
  await expect(fetchGfsProfile(profileRequest)).rejects.toThrow(/did not publish/)
  expect(mixed.count).toBe(1)
  mockProfile('wrongHeight')
  await expect(fetchGfsProfile(profileRequest)).rejects.toThrow(/unsupported/)
})

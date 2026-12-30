import { afterEach, expect, it, vi } from 'vitest'
import { HOUR } from '../time'
import { hrdpsGrid, loadHrdps, type HrdpsJob, type HrdpsReply } from './hrdps'
import { decodeHrdps } from './hrdpsDecoder'
import { BC_REPLAY_BOUNDS, type ForecastGrid } from './types'

const issued = Date.UTC(2026, 11, 29, 12)
const pg = { west: -122.77, east: -122.73, south: 53.89, north: 53.93 }

afterEach(() => {
  vi.unstubAllGlobals()
  vi.useRealTimers()
})

it('keeps a local nominal pitch, caps large views and rejects unrenderable regional edges', () => {
  const local = hrdpsGrid(pg)
  const dx = (local.east - local.west) / (local.width - 1)
  expect(dx * Math.cos((53.91 * Math.PI) / 180)).toBeCloseTo(0.0225)
  expect((local.north - local.south) / (local.height - 1)).toBeCloseTo(0.0225)
  expect(local.west).toBeLessThanOrEqual(pg.west)
  expect(local.east).toBeGreaterThanOrEqual(pg.east)
  expect(hrdpsGrid(BC_REPLAY_BOUNDS)).toMatchObject({ width: 400, height: 300 })
  expect(hrdpsGrid({ ...pg, east: pg.east + 360, west: pg.west + 360 })).toEqual(local)
  expect(() => hrdpsGrid({ west: 5, east: 7, north: 54, south: 53 })).toThrow(/cover/)
  // Within the rectangular envelope but far outside its curved northern edge.
  expect(() => hrdpsGrid({ west: -45, east: -44, north: 70, south: 69 })).toThrow(/cover/)
})

function reply({ grid, now }: HrdpsJob) {
  const start = Math.floor(now / (3 * HOUR)) * 3 * HOUR
  const times = [start, start + 3 * HOUR, start + 6 * HOUR]
  const fill = (grid: ForecastGrid, value: number) => new Float32Array(grid.width * grid.height).fill(value)
  const slices = times.map((_, i) => ({ u: fill(grid, 3), v: fill(grid, 4), pressure: fill(grid, 1000 + i) }))
  return { times, issued, slices }
}

function stubWorker(read: (data: HrdpsJob) => HrdpsReply | undefined) {
  const terminate = vi.fn()
  vi.stubGlobal(
    'Worker',
    class {
      terminate = terminate
      onmessage!: (event: { data: HrdpsReply }) => void
      postMessage(job: HrdpsJob) {
        const data = read(job)
        if (data) this.onmessage({ data })
      }
    },
  )
  return terminate
}

it('opens on the nearest valid UTC frame, preserves missing fields and expires the one-view cache', async () => {
  vi.useFakeTimers()
  const now = issued + 10 * HOUR + 29 * 60_000
  vi.setSystemTime(now)
  const terminate = stubWorker(reply)
  const run = await loadHrdps(pg, undefined, true)
  expect(run.model).toBe('hrdps_native')
  expect(run.availableFields).toEqual(['wind', 'pressure'])
  expect(run.availableLevels).toEqual(['surface'])
  expect(run.attribution).toContain('2026-12-29 12 UTC')
  expect(run.attribution).toContain(`${run.grid.width}×${run.grid.height}`)
  expect(run.attribution).toContain('~2.5×2.5 km')
  expect(run.currentIndex).toBe(0)
  expect(run.times).toEqual([9, 12, 15].map((hour) => issued + hour * HOUR))
  expect(run.frame(0).fields.wind[0]).toBe(18)
  expect(run.frame(2).fields.pressure[0]).toBe(1002)
  expect(run.frame(1).fields.humidity[0]).toBeNaN()
  expect(run.frame(1, 850).u[0]).toBeNaN()
  expect(await loadHrdps(pg)).toBe(run)
  vi.setSystemTime(now + 2 * 60_000)
  expect((await loadHrdps(pg)).currentIndex).toBe(1)
  expect(terminate).toHaveBeenCalledTimes(1)
  vi.setSystemTime(now + 11 * 60_000)
  expect(await loadHrdps(pg)).not.toBe(run)
  await loadHrdps(pg, undefined, true)
  await loadHrdps({ ...pg, north: 54.1 })
  expect(terminate).toHaveBeenCalledTimes(4)
})

it('terminates on abort, propagates mirror errors, and rejects stale or incomplete replies', async () => {
  vi.useFakeTimers()
  vi.setSystemTime(issued + 10 * HOUR)
  const terminate = stubWorker(() => undefined)
  const controller = new AbortController()
  const pending = loadHrdps(pg, controller.signal, true)
  controller.abort()
  await expect(pending).rejects.toMatchObject({ name: 'AbortError' })
  expect(terminate).toHaveBeenCalledOnce()
  stubWorker(() => ({ error: 'HRDPS changed during retrieval.' }))
  await expect(loadHrdps(pg)).rejects.toThrow(/changed/)
  stubWorker((job) => ({ ...reply(job), issued: issued - 24 * HOUR }))
  await expect(loadHrdps(pg)).rejects.toThrow(/time/)
  stubWorker((job) => ({ ...reply(job), slices: [] }))
  await expect(loadHrdps(pg)).rejects.toThrow(/incomplete/)
})

// ECCC HRDPS UGRD_AGL-10m, 2026-12-29 12 UTC +10 h via Dynamical (OGL-Canada).
// Keep only the GRIB headers and JPEG2000 SIZ, shorten the message lengths
// and substitute one known unpacked pixel from the ecCodes reference.
function header() {
  const hex = [
    '475249420000000200000000000000f0',
    '00000015010036000004010107ea0c1d0c00000002',
    '0000005403000031ff380000000106ffffffffffffffffffffffffffffff000009ec0000050a00000000ffffffff',
    '80bbb8a51493029c3800fed26102858aeb000057e4000057e4408226aac80e9f0f3600000000',
    '0000002204000000000202023232000000000000025867000000000affffffffffff',
    '00000017050031ff380028c3539ae8800300010c0000ff',
    '0000000606ff',
    '0000003407',
    'ff4fff5100290000000009ec0000050a0000000000000000000009ec0000050a000000000000000000010b0101',
    'ffd937373737',
  ].join('')
  return new Uint8Array(hex.match(/../g)!.map((value) => parseInt(value, 16)))
}

it('rescales signed GRIB2 binary and decimal factors and releases the JPEG2000 decoder', () => {
  const dispose = vi.fn()
  class J2KDecoder {
    getEncodedBuffer(size: number) {
      return new Uint8Array(size)
    }
    decode = vi.fn()
    getFrameInfo() {
      return { width: 2540, height: 1290, bitsPerSample: 12, componentCount: 1, isSigned: false }
    }
    getIsReversible() {
      return true
    }
    getDecodedBuffer() {
      const pixels = new Uint16Array(2540 * 1290)
      pixels[0] = 2711
      return new Uint8ClampedArray(pixels.buffer)
    }
    delete = dispose
  }
  const codec = { J2KDecoder }
  const data = header()
  const values = decodeHrdps(data.buffer, 'UGRD', codec, issued, 10)
  expect(values[0]).toBe(12.72698974609375)
  expect(dispose).toHaveBeenCalledOnce()
  expect(() => decodeHrdps(data.buffer, 'VGRD', codec, issued, 10)).toThrow(/field/)
  expect(() => decodeHrdps(data.buffer, 'UGRD', codec, issued, 9)).toThrow(/time/)
  expect(() => decodeHrdps(data.buffer, 'UGRD', codec, issued - HOUR, 10)).toThrow(/run/)
  for (const offset of [37 + 46, 37 + 54, 37 + 71, 37 + 72, 178 + 5, 189 + 8, 189 + 42]) {
    const changed = data.slice()
    changed[offset] ^= 1
    expect(() => decodeHrdps(changed.buffer, 'UGRD', codec, issued, 10)).toThrow(/HRDPS/)
  }
  expect(dispose).toHaveBeenCalledOnce()
})

import { readFileSync } from 'node:fs'
import { gunzipSync } from 'node:zlib'
import { describe, expect, it } from 'vitest'
import { settledValue, testRegistry } from '@/lib/state/testing'
import { gridRead } from './state/web'
import {
  LAND,
  PROTECTED,
  UNKNOWN,
  PASS,
  PARK,
  STEEP,
  defaults,
  decode,
  screen,
  fromLngLat,
  centre,
  share,
  type Grid,
} from './model'
import { initial, patch, settings } from './route'
import { makeSheets } from './sheets'
import { corridorFile } from '@/pages/dev-corridor/testing/corridorFile'

const packed = readFileSync(corridorFile('screening/bc.bin.gz'))
const grid = decode(gunzipSync(packed))

// Off-mask, wind only, solar only, both, distant, protected + steep, slope boundary,
// no PV, no wind and no elevation. The complete sample stays fixed across modes.
const f = LAND
const fixture: Grid = {
  width: 10,
  height: 1,
  west: 0,
  north: 1,
  date: 'test',
  flags: Uint8Array.of(11, f + 10, f + 11, f + 11, f + 11, f + 11 + PROTECTED, f + 11, f, f + 11, f + 11),
  wind: Uint8Array.of(70, 70, 69, 70, 71, 70, 70, 70, 255, 70),
  reach: Uint16Array.of(0, 250, 250, 250, 251, 250, 250, 250, 250, 250),
  slope: Uint8Array.of(0, 15, 15, 15, 15, 16, 16, 15, 15, 15),
  metres: Int16Array.of(0, 12, 12, 12, 12, 12, 12, 12, 12, -32768),
}
describe('BC screening logic', () => {
  it('includes exact resource and reach boundaries, removes each site once, and keeps gaps visible', () => {
    const r = screen(fixture, { ...defaults, slope: 8 })
    expect(r).toMatchObject({
      area: 9,
      unknown: 3,
      missingWind: 1,
      missingPV: 1,
      missingTerrain: 1,
      windy: 5,
      sunny: 5,
      either: 6,
      candidates: 6,
      near: 5,
      parks: 1,
      steep: 1,
      net: 3,
      netWind: 2,
      netSolar: 2,
      both: 1,
    })
    expect(r.bits[0]).toBe(0)
    expect(r.bits[3] & PASS).toBe(PASS)
    expect(r.bits[5] & (PARK | STEEP)).toBe(PARK | STEEP)
    expect([...r.bits.slice(7)]).toEqual([f + UNKNOWN, f + UNKNOWN, f + UNKNOWN])
    expect(r.distanceCurve.slice(24, 27)).toEqual([0, 3, 4])
    expect(share(r.net, r.area)).toBe('33.3%')
  })
  it('includes overlap once for a single resource and honours the exclusions independently', () => {
    for (const resource of ['wind', 'solar'] as const) {
      expect(screen(fixture, { ...defaults, slope: 8, resource })).toMatchObject({
        unknown: 3,
        net: 2,
        both: 0,
        candidates: 5,
      })
    }
    expect(screen(fixture, { ...defaults, parks: false })).toMatchObject({ net: 5, both: 3 })
    const empty = screen(fixture, { ...defaults, solar: 1300, wind: 10 })
    expect(empty.net).toBe(0)
    expect(empty.distanceCurve.every((value) => value === 0)).toBe(true)
  })
  it('shares thresholds, display and selection, dropping defaults and invalid choices', () => {
    const params = new URLSearchParams('view=screening&wind=NaN&solar=1150&distance=-2&slope=0&cell=999&stage=x')
    expect(settings(params, fixture)).toEqual(initial)
    const values = {
      ...initial,
      wind: 8.3,
      solar: 1200,
      distance: 44,
      parks: false,
      plan: true,
      cell: 2,
      stage: 'lines' as const,
    }
    const next = patch(params, values)
    expect(settings(next, fixture)).toEqual(values)
    expect(patch(next, initial).toString()).toBe('view=screening')
  })
})

describe('2026 BC Albers grid', { timeout: 30000 }, () => {
  it('loads the packed file through the page registry and rejects a truncated or invalid binary', async () => {
    const registry = testRegistry({ dataFiles: { bytes: async () => packed } })
    try {
      const read = await settledValue(registry, gridRead('/screen.bin.gz'))
      expect(read.date).toEqual('2026-12-29')
      expect(read.flags.length).toEqual(1620 * 1380)
      expect(read.metres[1206232]).toEqual(576)
    } finally {
      registry.dispose()
    }
    expect(() => decode(packed)).toThrow(/grid is incomplete/)
    expect(() => decode(packed.subarray(0, 7))).toThrow(/grid is incomplete/)
  })
  it('matches independent equal-area counts and the cumulative line curve', () => {
    const r = screen(grid, defaults)
    expect(r).toMatchObject({
      area: 947951,
      unknown: 4700,
      missingPV: 4700,
      missingWind: 0,
      missingTerrain: 0,
      windy: 157872,
      sunny: 181111,
      either: 324605,
      near: 154982,
      parks: 10607,
      steep: 0,
      net: 144375,
      netWind: 37871,
      netSolar: 114080,
      both: 7576,
    })
    expect(r.net).toBe(r.netWind + r.netSolar - r.both)
    expect(r.distanceCurve[25]).toBe(r.net)
    expect(r.distanceCurve[50]).toBe(200400)
    expect(r.distanceCurve[100]).toBe(244734)
    expect(r.distanceCurve.every((n, i, a) => i === 0 || n >= a[i - 1])).toBe(true)
    const strict = screen(grid, { ...defaults, wind: 8, solar: 1000, distance: 35, slope: 8 })
    expect(strict).toMatchObject({ near: 344720, net: 170794, netWind: 1352, netSolar: 170074, both: 632 })
    expect(strict.distanceCurve[35]).toBe(strict.net)
  })
  it('locates Prince George at a real cell and keeps both renderers on the selected classification', () => {
    const pg = fromLngLat(grid, -122.7497, 53.9171)!
    expect(pg).toBe(1206232)
    const [lng, lat] = centre(grid, pg)
    expect(lng).toBeCloseTo(-122.755823, 5)
    expect(lat).toBeCloseTo(53.919533, 5)
    expect([grid.wind[pg], grid.reach[pg], grid.slope[pg], grid.metres[pg]]).toEqual([48, 18, 1, 576])
    const { sheets, update } = makeSheets(grid)
    const first = screen(grid, defaults)
    update(first)
    expect(sheets[5][pg] >> 4).toBe(2)
    update(screen(grid, { ...defaults, solar: 1000 }))
    expect(sheets[5][pg] >> 4).toBe(5)
    update(screen(grid, { ...defaults, solar: 1000, wind: 4.8 }))
    expect(sheets[5][pg] >> 4).toBe(6)
    update(first)
    expect(sheets[5][pg] >> 4).toBe(2)
  })
})

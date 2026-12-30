import { replayPath } from '../testing/replayPath'
import { readFileSync } from 'node:fs'
import { gunzipSync } from 'node:zlib'
import { describe, expect, it } from 'vitest'
import { sampleField } from '../forecast/sample'
import { decodeTransport } from '../forecast/transport'
import { REPLAY_BOUNDS } from '../forecast/types'
import { atmosphericRivers } from './rivers'

const grid = { width: 81, height: 61, west: -20, east: 20, north: 15, south: -15 }
const empty = () => new Float32Array(grid.width * grid.height)
function band(ivt: Float32Array, left: number, right: number, top: number, bottom: number, value = 250) {
  for (let y = top; y <= bottom; y++) ivt.fill(value, y * grid.width + left, y * grid.width + right + 1)
}

describe('atmospheric river candidate screen', () => {
  it('uses inclusive IVT and great-circle sample span with high-latitude longitude contraction', () => {
    const ivt = empty()
    band(ivt, 20, 60, 30, 30)
    const [candidate] = atmosphericRivers(grid, ivt)
    expect(candidate.label).toEqual([0, 0])
    expect(candidate.maximum).toBe(250)
    expect(candidate.spanKm).toBeCloseTo(2223.9, 1)
    expect(candidate.aspect).toBeCloseTo(41)
    expect(candidate.touchesEdge).toBe(false)
    expect(candidate.touchesMissing).toBe(false)
    expect(atmosphericRivers({ ...grid, north: 75, south: 45 }, ivt)).toEqual([])
    band(ivt, 20, 60, 30, 30, 249.99)
    expect(atmosphericRivers(grid, ivt)).toEqual([])
  })

  it('excludes broad storms and short corridors, even when intense', () => {
    const ivt = empty()
    band(ivt, 20, 60, 10, 50, 1100)
    expect(atmosphericRivers(grid, ivt)).toEqual([])
    ivt.fill(0)
    band(ivt, 20, 55, 30, 30, 1500) // 1,946 km
    expect(atmosphericRivers(grid, ivt)).toEqual([])
  })

  it('does not join across gaps, corners or a row break', () => {
    const ivt = empty()
    band(ivt, 10, 70, 10, 10)
    ivt[10 * grid.width + 40] = NaN
    band(ivt, 10, 40, 20, 20)
    band(ivt, 41, 70, 21, 21)
    band(ivt, 60, 80, 40, 40)
    band(ivt, 0, 20, 41, 41)
    expect(atmosphericRivers(grid, ivt)).toEqual([])
  })

  it('leaves touching holes open, flags missing support and chooses a label on a qualifying sample', () => {
    const ivt = empty()
    band(ivt, 10, 70, 26, 34)
    ivt[30 * grid.width + 40] = NaN
    ivt[31 * grid.width + 41] = 200
    const [candidate] = atmosphericRivers(grid, ivt)
    expect(candidate.touchesMissing).toBe(true)
    expect(candidate.touchesEdge).toBe(false)
    expect(sampleField(grid, ivt, ...candidate.label)).toBe(250)
    expect(candidate.outline).toHaveLength(3)
    // Signed shoelace area in grid degrees must exclude both voids.
    let twiceArea = 0
    for (const ring of candidate.outline) {
      expect(ring[0]).toEqual(ring[ring.length - 1])
      for (let i = 1; i < ring.length; i++) {
        const [x, y] = ring[i - 1]
        const [u, v] = ring[i]
        twiceArea += x * v - u * y
      }
    }
    expect(Math.abs(twiceArea) / 2).toBe((61 * 9 - 2) * 0.5 ** 2)
  })

  it('clips rings at domain borders and ranks supported components by maximum IVT', () => {
    const ivt = empty()
    band(ivt, 10, 70, 0, 0, 1800) // Entirely on the edge, no supported interior label.
    band(ivt, 10, 70, 18, 20, 260)
    band(ivt, 0, 55, 25, 30, 800)
    const candidates = atmosphericRivers(grid, ivt)
    expect(candidates.map((c) => c.maximum)).toEqual([800, 260])
    expect(candidates.map((c) => c.touchesEdge)).toEqual([true, false])
    expect(Math.min(...candidates[0].outline[0].map((p) => p[0]))).toBe(grid.west)
  })

  it('ignores missing or incomplete frames and unsupported grid geometry', () => {
    expect(atmosphericRivers(grid, empty().fill(NaN))).toEqual([])
    expect(atmosphericRivers(grid, empty().fill(Infinity))).toEqual([])
    expect(atmosphericRivers(grid, empty().subarray(2))).toEqual([])
    expect(atmosphericRivers({ ...grid, east: grid.west }, empty())).toEqual([])
  })

  it('screens the Pacific replay on its native grid and keeps every marker on supported IVT', () => {
    const path = replayPath('ivt-pacific-20241119.bin.gz')
    const planes = decodeTransport(gunzipSync(readFileSync(path)))
    const pacific = { ...REPLAY_BOUNDS, width: 121, height: 69 }
    const results = planes.map((plane) => atmosphericRivers(pacific, plane))
    expect(results).toHaveLength(24)
    // 20 Nov 2024 00 UTC, +24 h. The moisture corridor extends beyond the crop.
    expect(results[7]).toHaveLength(1)
    const [river] = results[7]
    expect(river.maximum).toBe(1054)
    expect(river.spanKm).toBeCloseTo(3422.56, 2)
    expect(river.aspect).toBeCloseTo(2.045, 3)
    expect(river.touchesEdge).toBe(true)
    expect(river.outline).toHaveLength(3)
    for (const [frame, candidates] of results.entries()) {
      for (const c of candidates) {
        expect(sampleField(pacific, planes[frame], ...c.label)).toBeGreaterThanOrEqual(250)
        expect(
          c.outline.every((ring) => ring[0][0] === ring[ring.length - 1][0] && ring[0][1] === ring[ring.length - 1][1]),
        ).toBe(true)
      }
    }
  }, 15_000)
})

import { describe, expect, it } from 'vitest'
import type { SatelliteGrid } from '../imagery/satellite'
import { CLOUD_HEIGHT_STOPS, cloudHeightColor, satelliteVolume } from './index'

const sample: SatelliteGrid = {
  time: '2025-07-01T02:10:00Z',
  startTime: '2025-07-01T02:10:35Z',
  endTime: '2025-07-01T02:19:43Z',
  source: 'goes',
  sourceUrl: 'https://example.com/height.nc',
  site: 'GOES-18',
  width: 3,
  height: 2,
  bounds: [-125, 49, -122, 51],
  heights: Float32Array.of(0, NaN, 20_000, 10_000, 12_345, 3125),
}

describe('GOES cloud-top surface', () => {
  it('retains the mapped edges, scan identity, south-first rows and original retrieval gaps', () => {
    const volume = satelliteVolume(sample)
    expect(volume).toMatchObject({
      width: 3,
      height: 2,
      depth: 64,
      topKm: 20,
      bottomKm: 0,
      bounds: sample.bounds,
      site: sample.site,
      time: sample.time,
      sourceUrl: sample.sourceUrl,
    })
    const {
      satellite: { heights, cloud, startTime, endTime },
      data,
    } = volume
    expect([startTime, endTime]).toEqual([sample.startTime, sample.endTime])
    expect(heights).toEqual(Float32Array.of(0, NaN, 20, 10, 12.345, 3.125))
    expect(sample.heights[4]).toBe(12_345)
    expect(data.every((v) => v === 0)).toBe(true)
    expect(cloud[0]).toBe(255)
    expect(cloud[2 + 6 * 63]).toBe(255)
    for (let xy = 0; xy < 6; xy++) {
      const weights = Array.from({ length: 64 }, (_, z) => cloud[xy + 6 * z])
      expect(weights.filter(Boolean).length).toBeLessThanOrEqual(2)
      expect(weights.reduce((a, b) => a + b)).toBe(xy === 1 ? 0 : 255)
      if (xy >= 3) {
        const center = weights.reduce((sum, weight, z) => sum + (z + 0.5) * weight, 0) / 255
        expect((center * 20) / 64).toBeCloseTo(heights[xy], 2)
      }
    }
  })

  it('keeps a short eastward extent across the date line', () => {
    const volume = satelliteVolume({ ...sample, bounds: [174, 45, -178, 49] })
    expect(volume.bounds).toEqual([174, 45, 182, 49])
    expect(volume.satellite.heights[0]).toBe(0)
    expect(volume.satellite.heights[2]).toBe(20)
  })

  it('leaves invalid heights transparent and rejects impossible texture shapes', () => {
    const invalid = { ...sample, heights: Float32Array.of(NaN, Infinity, -1, 20_001, NaN, NaN) }
    const { cloud, heights } = satelliteVolume(invalid).satellite
    expect(heights.every(Number.isNaN)).toBe(true)
    expect(cloud.every((v) => v === 0)).toBe(true)
    expect(() => satelliteVolume({ ...sample, width: 2 })).toThrow(/dimensions/)
    expect(() => satelliteVolume({ ...sample, width: 257, height: 1, heights: new Float32Array(257) })).toThrow(
      /dimensions/,
    )
  })

  it('uses the exact colours displayed by the height legend', () => {
    for (const [height, hex] of CLOUD_HEIGHT_STOPS) {
      expect(cloudHeightColor(height)).toEqual(Array.from(Buffer.from(hex.slice(1), 'hex')))
    }
    expect(cloudHeightColor(1)).toEqual([73, 125, 184])
    expect(cloudHeightColor(-1)).toEqual(cloudHeightColor(0))
    expect(cloudHeightColor(25)).toEqual(cloudHeightColor(20))
    expect(cloudHeightColor(NaN)).toEqual([0, 0, 0])
  })
})

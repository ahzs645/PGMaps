import { replayPath } from '../testing/replayPath'
import { readFileSync } from 'node:fs'
import { gunzipSync } from 'node:zlib'
import { expect, it } from 'vitest'
import type { ForecastAtmosphere } from '../forecast'
import { decodeInterior } from '../forecast/interior'
import { sampleUpperWind } from '../radar-volume/upperWind'
import { decodeHumidity, humidityCode, humidityStats, humidityVolume } from './humidity'

const field = (value: number) => new Float32Array(4).fill(value)
function atmosphere(): ForecastAtmosphere {
  return {
    grid: { width: 2, height: 2, west: -124, east: -122, south: 53, north: 55 },
    time: Date.UTC(2026, 11, 29, 3),
    issuedAt: Date.UTC(2026, 11, 29),
    provider: 'ECCC HRDPS',
    sourceUrl: 'https://example.com/',
    surfacePressure: field(950),
    pressure: field(1015),
    terrain: field(500),
    u: field(-20),
    v: field(10),
    humidity: field(100),
    temperature: field(5),
    levels: [
      { level: 925, height: field(700), humidity: Float32Array.of(0, 20, 40, 60), u: field(1), v: field(5) },
      { level: 900, height: field(1100), humidity: Float32Array.of(40, 60, 80, 100), u: field(3), v: field(1) },
    ],
  }
}

it('distinguishes zero humidity from missing and invalid codes and rounds to half a percent', () => {
  expect([NaN, Infinity, -1, 0, 0.24, 0.25, 73.59, 100, 101].map(humidityCode)).toEqual([0, 0, 0, 2, 2, 3, 149, 202, 0])
  expect([0, 1, 2, 3, 149, 202, 203, 255, 2.5, NaN].map(decodeHumidity)).toEqual([
    null,
    null,
    0,
    0.5,
    73.5,
    100,
    null,
    null,
    null,
    null,
  ])
})

it('keeps the grid on cell centres, flips north-first rows and pairs winds at their own heights', () => {
  const frame = atmosphere()
  const volume = humidityVolume(frame)
  expect(volume).toMatchObject({
    width: 2,
    height: 2,
    depth: 55,
    bottomKm: 0,
    topKm: 11,
    datum: 'asl',
    site: 'HRDPS',
    bounds: [-125, 52, -121, 56],
    time: '2026-12-29T03:00:00.000Z',
    sourceUrl: frame.sourceUrl,
  })
  expect(volume.atmosphere).toBe(frame)
  expect(volume.surfaceFlow?.level).toBe('surface')
  expect(volume.surfaceFlow?.u).toBe(frame.u)
  expect(volume.upperWind?.levels).toBe(frame.levels)
  expect(sampleUpperWind(volume.upperWind!, -124, 55, 900)).toEqual({ lower: 925, upper: 900, u: 2, v: 3 })
  for (const wind of [volume.surfaceFlow, volume.upperWind]) {
    expect(wind?.issuedAt).toBe(frame.issuedAt)
    expect(wind?.time).toBe(frame.time)
    expect(wind?.sourceUrl).toBe(frame.sourceUrl)
    expect(wind?.provider).toBe(frame.provider)
  }
  const slice = (z: number) => Array.from(volume.data.slice(4 * z, 4 * z + 4)).map(decodeHumidity)
  expect(slice(2)).toEqual([null, null, null, null])
  expect(slice(3)).toEqual([40, 60, 0, 20])
  expect(slice(4)).toEqual([60, 80, 20, 40])
  expect(slice(5)).toEqual([80, 100, 40, 60])
  expect(slice(6)).toEqual([null, null, null, null])
  expect(humidityStats(volume)).toEqual({
    total: 220,
    count: 12,
    maximum: 100,
    peakIndex: 21,
    eligible: 1,
    fraction: 1 / 12,
  })
  expect(humidityStats(volume, 80)).toMatchObject({ eligible: 3, fraction: 0.25 })
})

it('uses local HGT and surface pressure and does not fill holes with 2 m RH or wind', () => {
  const frame = atmosphere()
  frame.levels[0].height.fill(720)
  frame.levels[1].height.fill(1020)
  frame.levels[0].u.fill(NaN)
  frame.surfacePressure[1] = 915
  frame.terrain[2] = 730
  frame.levels[1].humidity[3] = NaN
  const volume = humidityVolume(frame)
  expect(humidityStats(volume)).toMatchObject({ count: 1, maximum: 24, peakIndex: 18, eligible: 0, fraction: 0 })
  expect(decodeHumidity(volume.data[18])).toBe(24)
  expect(frame.levels[1].humidity[3]).toBeNaN()
})

it('requires a valid adjacent bracket and leaves unobserved and inverted columns blank', () => {
  const frame = atmosphere()
  frame.levels.push({ level: 850, height: field(1500), humidity: field(99), u: field(5), v: field(9) })
  frame.levels[1].humidity[0] = NaN
  frame.levels[1].height[1] = NaN
  frame.levels[1].humidity[2] = 101
  frame.surfacePressure[3] = NaN
  expect(humidityStats(humidityVolume(frame))).toEqual({
    count: 0,
    total: 220,
    maximum: null,
    peakIndex: -1,
    eligible: 0,
    fraction: null,
  })
  const inverted = atmosphere()
  inverted.levels[1].height.fill(650)
  expect(humidityStats(humidityVolume(inverted)).count).toBe(0)
  inverted.levels.reverse()
  expect(() => humidityVolume(inverted)).toThrow(/pressure/)
  const truncated = atmosphere()
  truncated.levels[0].height = new Float32Array(3)
  expect(() => humidityVolume(truncated)).toThrow(/grid/)
})

it('reproduces the three archived Prince George profiles and keeps unsupported altitudes blank', () => {
  const file = readFileSync(replayPath('hrdps-interior.bin.gz'))
  const run = decodeInterior(gunzipSync(file))
  const expected = [
    { count: 443328, eligible: 74904, centre: [null, 48, 77, 62, null] },
    { count: 443511, eligible: 61507, centre: [null, 57.5, 39.5, 6.5, null] },
    { count: 443863, eligible: 24720, centre: [null, 64.5, 21.5, 32, null] },
  ]
  expected.forEach(({ count, eligible, centre }, index) => {
    const frame = run.atmosphere!(index)
    const volume = humidityVolume(frame)
    expect(volume.time).toBe(new Date(run.times[index]).toISOString())
    expect(volume.upperWind?.levels).toHaveLength(14)
    expect(humidityStats(volume)).toMatchObject({ total: 645535, count, eligible, maximum: 100 })
    // Prince George at 0.7, 0.9, 4.5, 8.7 and 8.9 km ASL. The model
    // ground is 606 m here but the 925 hPa surface is below ground.
    const rh = [3, 4, 22, 43, 44].map((z) => decodeHumidity(volume.data[z * 121 * 97 + 48 * 121 + 60]))
    expect(rh).toEqual(centre)
  })
})

import { describe, expect, it } from 'vitest'
import { splitLeg } from '../fieldNotes/track'
import { barometricSamples, pressureAltitude, type PressureSample } from './barometer'
import { statsRows } from './format'
import { noisyTrack } from './fixtures/noisyTrack'
import { activityStats } from './trackStats'

/** The pressure that reads as `metres` in the standard atmosphere. */
const pressureAt = (metres: number) => 1013.25 * (1 - metres / 44_330.77) ** (1 / 0.190263)

/** Fifteen rises of 20 m (or none) with a fall after each: 300 m up in all, little of it 10 m at a time to GPS. */
function rolling(drift = 0, rise = 20) {
  const legs = Array.from({ length: 30 }, (_, i) => ({
    kind: 'walk' as const,
    metres: 200,
    speed: 1.2,
    climb: i % 2 ? -rise : rise,
  }))
  const { samples, dem: ground } = noisyTrack({ legs, seed: 4 })
  const start = samples[0].t
  return {
    samples: samples.map(
      (s, i): PressureSample => ({
        ...s,
        pressure: pressureAt(ground[i]) + (drift * (s.t - start)) / 3_600_000 + 0.03 * Math.sin(i * 12.9),
      }),
    ),
    ground,
    spans: [{ started: start, ended: samples[samples.length - 1].t }],
  }
}

describe('barometer', () => {
  it('reads height from pressure as the standard atmosphere does', () => {
    expect(pressureAltitude(1013.25)).toBeCloseTo(0, 6)
    expect(pressureAltitude(898.75)).toBeCloseTo(1000, -1)
    expect(pressureAltitude(pressureAt(742))).toBeCloseTo(742, 6)
  })

  it.each([0, 1.5])('counts rises GPS altitude misses, with %s hPa an hour of weather', (drift) => {
    const { samples, ground, spans } = rolling(drift)
    const read = barometricSamples(samples)!
    const gps = activityStats(samples, spans)
    const baro = activityStats(read, spans, { barometric: true })
    expect(baro.elevation).toMatchObject({ source: 'barometer', noiseM: 2 })
    expect(Math.abs(baro.elevation.ascentM - 300)).toBeLessThan(45)
    expect(Math.abs(gps.elevation.ascentM - 300)).toBeGreaterThan(Math.abs(baro.elevation.ascentM - 300))
    const error = read.reduce((sum, s, i) => sum + Math.abs(s.altitude! - ground[i]), 0) / read.length
    expect(error).toBeLessThan(8)
  })

  it('finds almost no climb on level ground while the weather changes', () => {
    const { samples, spans } = rolling(1.5, 0)
    const { elevation } = activityStats(barometricSamples(samples)!, spans, { barometric: true })
    expect(elevation.ascentM).toBeLessThan(15)
  })

  it('leaves the track to GPS when the sensor or the GPS cannot carry it', () => {
    const { samples } = rolling()
    expect(barometricSamples(samples.map((s, i) => (i % 3 ? s : { ...s, pressure: null })))).toBeNull()
    expect(barometricSamples(samples.map((s) => ({ ...s, altitude: null })))).toBeNull()
    expect(barometricSamples(samples.map((s) => ({ ...s, pressure: 20 })))).toBeNull()
    expect(barometricSamples([])).toBeNull()
  })

  it('reads fifty thousand fixes', () => {
    const many = Array.from({ length: 50_000 }, (_, i): PressureSample => {
      const metres = 700 + 50 * Math.sin(i / 400)
      return {
        t: i * 5000,
        lon: -122.75 + i * 1e-4,
        lat: 53.9,
        altitude: metres,
        altitudeAccuracy: 5,
        pressure: pressureAt(metres),
      }
    })
    const stats = activityStats(barometricSamples(many)!, [{ started: 0, ended: many.at(-1)!.t }], { barometric: true })
    expect(stats.fixes).toBe(50_000)
    expect(stats.elevation.maxM).toBeGreaterThan(740)
    expect(statsRows(stats).map(([label]) => label)).toContain('Climb (barometer)')
  })
})

describe('splitLeg', () => {
  const leg = (n: number) => Array.from({ length: n }, (_, i) => i)
  it('keeps a leg that fits whole', () => {
    expect(splitLeg(leg(5), 5)).toEqual([[0, 1, 2, 3, 4]])
    expect(splitLeg(leg(2), 5)).toEqual([[0, 1]])
  })
  it('starts each part on the last fix of the one before and never leaves one alone', () => {
    expect(splitLeg(leg(6), 5)).toEqual([
      [0, 1, 2, 3, 4],
      [4, 5],
    ])
    expect(splitLeg(leg(9), 5)).toEqual([
      [0, 1, 2, 3, 4],
      [4, 5, 6, 7, 8],
    ])
    for (let n = 2; n < 40; n++) {
      const parts = splitLeg(leg(n), 5)
      expect(parts.every((p) => p.length >= 2 && p.length <= 5)).toBe(true)
      expect(parts.flatMap((p, i) => (i ? p.slice(1) : p))).toEqual(leg(n))
    }
  })
})

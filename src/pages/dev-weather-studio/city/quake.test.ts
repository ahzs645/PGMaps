import { describe, expect, it } from 'vitest'
import {
  CITY_DAMPING,
  CITY_QUAKE_DURATION,
  CITY_S_CENTER_TIME,
  CITY_S_PULSE_DURATION,
  CITY_S_WAVE_SPEED,
  CITY_SWAY_GAIN,
  cityArrival,
  cityPeriod,
  cityResponse,
  citySway,
} from './quake'
import { CITY_SPAN } from './types'

describe('synthetic city S wave', () => {
  it('travels along the clockwise bearing, reaching the centre after every upstream corner', () => {
    const edge = CITY_SPAN / 2
    for (const bearing of [0, 90, 180, 270, -45, 405]) {
      const angle = (bearing * Math.PI) / 180
      const east = edge * Math.sin(angle)
      const north = edge * Math.cos(angle)
      const first = cityArrival(-east, -north, bearing)
      const last = cityArrival(east, north, bearing)
      expect(last - first).toBeCloseTo(CITY_SPAN / CITY_S_WAVE_SPEED, 10)
      expect(cityArrival(north, -east, bearing)).toBeCloseTo(CITY_S_CENTER_TIME, 10)
      expect(cityArrival(-edge, -edge, bearing)).toBeGreaterThan(0)
    }
    expect(cityArrival(-500, 0, 90)).toBe(1)
    expect(cityArrival(0, 500, 0)).toBe(3)
  })

  it('delays the same response across the map and supports fractional seeks in either direction', () => {
    const west = citySway(-500, 50, 31, 90, 0.6, 6.137)
    expect(Math.abs(west)).toBeGreaterThan(0.001)
    expect(citySway(500, 50, 31, 90, 0.6, 8.137)).toBeCloseTo(west, 10)
    expect(citySway(-500, 50, 31, 90, 0.6, 1)).toBe(0)
    expect(citySway(500, 50, 31, 90, 0.6, 2.999)).toBe(0)
    expect(citySway(-500, 50, 31, 90, 0.6, 6.137)).toBe(west)
    expect(citySway(-500, 50, 15, 90, 0.6, 6.137)).not.toBeCloseTo(west)
  })

  it('solves the relative-motion equation during excitation and free decay, including resonance', () => {
    // The packet has a Hann weight of 0.5 at 3 s and 1 at 6 s. At both
    // times the carrier cosines are exactly 0, +1 or −1.
    const dt = 0.00005
    for (const height of [6, 15, 30, 90]) {
      const natural = (2 * Math.PI) / cityPeriod(height)
      for (const [t, acceleration] of [
        [3, 0.805],
        [6, 0.3],
        [12, 0],
        [14.003, 0],
      ]) {
        const prev = cityResponse(height, t - dt)
        const x = cityResponse(height, t)
        const next = cityResponse(height, t + dt)
        const velocity = (next - prev) / (2 * dt)
        const curvature = (next - 2 * x + prev) / dt ** 2
        const residual = curvature + 2 * CITY_DAMPING * natural * velocity + natural ** 2 * x + acceleration
        expect(Math.abs(residual)).toBeLessThan(0.00001)
      }
    }
  })

  it('preserves displacement and velocity when excitation stops and rings down at the height-dependent period', () => {
    expect(cityPeriod(2)).toBe(0.2)
    expect(cityPeriod(30)).toBe(1)
    expect(cityPeriod(500)).toBe(3)
    for (const height of [12, 30, 45, 88]) {
      const period = cityPeriod(height) / Math.sqrt(1 - CITY_DAMPING ** 2)
      const decay = (2 * Math.PI * CITY_DAMPING) / cityPeriod(height)
      const t = CITY_S_PULSE_DURATION
      const x = cityResponse(height, t)
      expect(cityResponse(height, t + period)).toBeCloseTo(x * Math.exp(-decay * period), 10)
      const dt = 0.000001
      expect((x - cityResponse(height, t - dt)) / dt).toBeCloseTo((cityResponse(height, t + dt) - x) / dt, 4)
      expect(cityResponse(height, 0)).toBe(0)
      expect(cityResponse(height, dt) / dt).toBeCloseTo(0, 6)
    }
  })

  it('keeps the signed visual gain separate from the model and caps strength, displacement and loop time', () => {
    const sway = (time: number, strength = 1, height = 30) => citySway(0, 0, height, 0, strength, time)
    expect(sway(6, 0.4)).toBeCloseTo(cityResponse(30, 6 - CITY_S_CENTER_TIME) * 0.4 * CITY_SWAY_GAIN, 10)
    expect(sway(6, 2)).toBe(sway(6))
    expect(sway(6, -1)).toBe(0)
    expect(sway(6, NaN)).toBe(0)
    expect(sway(6, 1, 0)).toBe(0)
    expect(sway(-1)).toBe(0)
    expect(sway(CITY_QUAKE_DURATION - 0.0001, 1, 100)).toBeCloseTo(0, 7)
    expect(sway(CITY_QUAKE_DURATION)).toBe(0)
    for (const height of [1, 9, 15, 45, 112, 400]) {
      const values = Array.from({ length: CITY_QUAKE_DURATION * 20 }, (_, i) => sway(i / 20, 1, height))
      expect(Math.min(...values)).toBeLessThan(0)
      expect(Math.max(...values)).toBeGreaterThan(0)
      expect(Math.max(...values.map(Math.abs))).toBeLessThanOrEqual(Math.min(0.1 * height, 8))
    }
  })
})

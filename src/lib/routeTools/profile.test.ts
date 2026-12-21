import { describe, expect, it } from 'vitest'
import { profileTravelTime } from '@pgmaps/geo-toolkit/calculations/travel-time'
import {
  buildProfile,
  ELEVATION_HYSTERESIS_METRES,
  evenElevations,
  filledElevations,
  gradeClass,
  gradeSegments,
  routeTravelTime,
  touringActivity,
} from './profile'
import type { SampledLine } from './elevation'

function sampled(elevations: number[], spacing = 100): SampledLine {
  return {
    points: elevations.map((_, i) => [-122 + i * 0.001, 54]),
    distances: elevations.map((_, i) => i * spacing),
    elevations,
    backend: 'grid',
    credit: 'test',
  }
}

describe('route profile', () => {
  it('counts gain and loss with the documented hysteresis', () => {
    expect(ELEVATION_HYSTERESIS_METRES).toBe(3)
    // Noise of ±1 m on a flat route counts nothing; a real 50 m climb and 20 m descent count.
    const flat = buildProfile(sampled([500, 501, 499, 500, 501, 500]))
    expect(flat.gainMetres).toBe(0)
    expect(flat.lossMetres).toBe(0)
    const hill = buildProfile(sampled([500, 510, 530, 550, 540, 530]))
    expect(hill.gainMetres).toBe(50)
    expect(hill.lossMetres).toBe(20)
    expect(hill.minMetres).toBe(500)
    expect(hill.maxMetres).toBe(550)
    expect(hill.lengthMetres).toBe(500)
  })

  it('leaves out missing heights and counts them', () => {
    const profile = buildProfile(sampled([500, Number.NaN, 520, 540]))
    expect(profile.missing).toBe(1)
    expect(profile.gainMetres).toBe(40)
    expect(filledElevations([0, 100, 200, 300], [Number.NaN, 500, Number.NaN, 520])).toEqual([500, 500, 510, 520])
    expect(filledElevations([0, 1], [Number.NaN, Number.NaN])).toEqual([0, 0])
  })

  it('classes grades and merges short wobbles into stretches', () => {
    expect(gradeClass(0.2)).toBe('steep-up')
    expect(gradeClass(0.1)).toBe('up')
    expect(gradeClass(0)).toBe('level')
    expect(gradeClass(-0.1)).toBe('down')
    expect(gradeClass(-0.2)).toBe('steep-down')
    const distances = Array.from({ length: 21 }, (_, i) => i * 50)
    // 500 m climbing at 10 %, then 500 m level.
    const heights = distances.map((d) => (d <= 500 ? d * 0.1 : 50))
    const { segments, steepestGrade } = gradeSegments(distances, heights)
    expect(segments.map((s) => s.gradeClass)).toEqual(['up', 'level'])
    // The window straddles the top of the climb, so the change of class lands within it.
    expect(Math.abs(segments[0].toMetres - 500)).toBeLessThanOrEqual(75)
    expect(segments[0].grade).toBeGreaterThan(0.08)
    expect(steepestGrade).toBeCloseTo(0.1, 6)
    // A 30 m wobble on a long level stretch does not make a stretch of its own.
    const wobble = distances.map((d) => (d === 500 ? 3 : 0))
    expect(gradeSegments(distances, wobble).segments.map((s) => s.gradeClass)).toEqual(['level'])
    // A short steep climb at the end is not swallowed by the level ground before it.
    const late = distances.map((d) => (d < 700 ? 0 : (d - 700) * 0.12))
    const lateSegments = gradeSegments(distances, late)
    expect(lateSegments.segments.at(-1)!.gradeClass).toBe('up')
    expect(lateSegments.steepestGrade).toBeCloseTo(0.12, 6)
  })

  it('gives TrailProfile equal steps', () => {
    const heights = evenElevations({ distances: [0, 100, 300], elevations: [0, 10, 30] }, 3)
    expect(heights).toEqual([0, 10, 20, 30])
    expect(evenElevations({ distances: [0, 1], elevations: [Number.NaN, 1] })).toBeNull()
  })
})

describe('route travel time', () => {
  const profile = buildProfile(sampled([500, 600, 700, 600, 500], 1000))

  it('is the toolkit Munter time with the same hysteresis', () => {
    const time = routeTravelTime(profile, 'hike')
    const toolkit = profileTravelTime(
      profile.distances.map((distanceMeters, i) => ({ distanceMeters, elevationMeters: profile.elevations[i] })),
      'hike',
    )
    expect(time.hours).toBeCloseTo(toolkit.hours, 9)
    // 4 km + 200 m up (2 units) + 200 m down (1 unit) = 7 units at 4 an hour.
    expect(time.hours).toBeCloseTo(7 / 4, 9)
    expect(time.personal).toBe(false)
  })

  it('skis the descents of a ski tour, as the ski page did before it moved here', () => {
    const time = routeTravelTime(profile, 'ski-tour')
    // The ski page's own estimate: the toolkit's profile time, skinning up and skiing down.
    const ski = profileTravelTime(
      profile.distances.map((distanceMeters, i) => ({ distanceMeters, elevationMeters: profile.elevations[i] })),
      touringActivity,
    )
    expect(time.hours).toBeCloseTo(ski.hours, 9)
    expect(time.hours).toBeLessThan(routeTravelTime(profile, 'hike').hours)
  })

  it('takes a personal rate in the toolkit terms', () => {
    expect(routeTravelTime(profile, 'hike', { rate: 7 }).hours).toBeCloseTo(1, 9)
    const personal = routeTravelTime(profile, 'snowshoe', { rate: { snowshoe: 3.5 } })
    expect(personal.hours).toBeCloseTo(2, 9)
    expect(personal.personal).toBe(true)
  })

  it('still counts the distance when no height is known', () => {
    const blind = buildProfile(sampled([Number.NaN, Number.NaN, Number.NaN], 1000))
    expect(routeTravelTime(blind, 'hike').hours).toBeCloseTo(0.5, 9)
  })
})

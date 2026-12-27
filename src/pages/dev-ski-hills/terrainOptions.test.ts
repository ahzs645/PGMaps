import { readFileSync } from 'node:fs'
import { describe, expect, it } from 'vitest'
import { DEFAULT_MAP_OPTIONS, parseMapOptions } from '@/lib/mapOptions/mapOptions'
import { SKI_MAPS as HILLS } from './hills'
import { touringActivity } from '@/lib/routeTools/profile'
import { touringEstimate } from './routePlan'
import type { SkiHill } from './skiHill'
import {
  aspectText,
  customTerrainLabel,
  showsHillBand,
  skiMapDefaults,
  skiTerrainLabels,
  SKI_TERRAIN_KINDS,
} from './terrainOptions'

describe('aspectText', () => {
  it('names one arc by its ends, clockwise, across north too', () => {
    expect(aspectText(['N', 'NE', 'E'])).toBe('N–E')
    expect(aspectText(['E', 'N', 'NE'])).toBe('N–E')
    expect(aspectText(['NW', 'N', 'NE'])).toBe('NW–NE')
    expect(aspectText(['S'])).toBe('S')
  })
  it('lists sectors that are not one arc, and names none and all', () => {
    expect(aspectText(['N', 'E', 'S'])).toBe('N, E, S')
    expect(aspectText([])).toBe('no aspect')
    expect(aspectText(['N', 'NE', 'E', 'SE', 'S', 'SW', 'W', 'NW'])).toBe('all aspects')
  })
})

describe('customTerrainLabel', () => {
  it('follows the filter', () => {
    expect(customTerrainLabel(DEFAULT_MAP_OPTIONS)).toBe('Steep N–E slopes')
    expect(customTerrainLabel({ minSlope: 20, maxSlope: 30, aspects: ['S', 'SW'] })).toBe('S–SW slopes 20–30°')
    expect(
      customTerrainLabel({ minSlope: 35, maxSlope: 45, aspects: [...'N NE E SE S SW W NW'.split(' ')] as never }),
    ).toBe('Steep slopes')
    expect(customTerrainLabel({ minSlope: 10, maxSlope: 20, aspects: [] })).toBe('Custom filter (no aspect chosen)')
  })
  it('gives every offered kind a ski name', () => {
    const labels = skiTerrainLabels(DEFAULT_MAP_OPTIONS)
    for (const kind of SKI_TERRAIN_KINDS) expect(labels[kind]).toBeTruthy()
    expect(labels.slope).toBe('Slope angle (avalanche terrain)')
    expect(labels.flat).toBe('Low-angle terrain')
  })
})

describe('skiMapDefaults', () => {
  it("starts each hill on its own band, inside that hill's heights", () => {
    for (const entry of HILLS) {
      const hill = JSON.parse(readFileSync(`src/pages/dev-ski-hills/data/${entry.id}.json`, 'utf8')) as SkiHill
      const top = Math.max(...hill.lifts.map((lift) => lift.topM), ...hill.runs.map((run) => run.topM))
      const bottom = Math.min(...hill.lifts.map((lift) => lift.bottomM), ...hill.runs.map((run) => run.bottomM))
      const options = parseMapOptions(null, parseMapOptions(skiMapDefaults(entry.terrainBand)))
      expect(options.minElevation).toBe(entry.terrainBand.minElevation)
      expect(options.maxElevation).toBe(entry.terrainBand.maxElevation)
      // The band meets the hill: some of it is drawn.
      expect(options.minElevation).toBeLessThan(top)
      expect(options.maxElevation).toBeGreaterThan(bottom)
      expect(options.terrainAnalysis).toBeNull()
      expect(options.contours).toBe(true)
      expect(showsHillBand(options, entry.terrainBand)).toBe(true)
    }
  })
  it('keeps a band the person set over the hill’s, and other fields from the shared defaults', () => {
    const band = HILLS[0].terrainBand
    const options = parseMapOptions({ minElevation: 1200, maxElevation: 1500 }, parseMapOptions(skiMapDefaults(band)))
    expect([options.minElevation, options.maxElevation]).toEqual([1200, 1500])
    expect(options.aspects).toEqual(DEFAULT_MAP_OPTIONS.aspects)
    expect(showsHillBand(options, band)).toBe(false)
  })
  it('leaves the shared band alone for a hill without one', () => {
    const options = parseMapOptions(null, parseMapOptions(skiMapDefaults(null)))
    expect([options.minElevation, options.maxElevation]).toEqual([
      DEFAULT_MAP_OPTIONS.minElevation,
      DEFAULT_MAP_OPTIONS.maxElevation,
    ])
  })
})

/** A profile in 10 m steps from heights at each step. */
const profile = (heights: number[]) => heights.map((elevation, i) => ({ distanceM: i * 10, elevation }))

describe('touringEstimate', () => {
  it('skins up and skis down', () => {
    expect(touringActivity(0.3)).toBe('ski-tour')
    expect(touringActivity(0)).toBe('ski-tour')
    expect(touringActivity(-0.3)).toBe('ski-descent')
  })
  it('times a climb and a descent by the Munter method', () => {
    // 100 m up over 500 m (rate 4), then 100 m down over 500 m (rate 10).
    const up = Array.from({ length: 51 }, (_, i) => i * 2)
    const down = Array.from({ length: 50 }, (_, i) => 100 - (i + 1) * 2)
    const estimate = touringEstimate(profile([...up, ...down]))!
    expect(estimate.ascentMeters).toBeCloseTo(100)
    expect(estimate.descentMeters).toBeCloseTo(100)
    expect(estimate.distanceMeters).toBeCloseTo(1000)
    // (0.5 km + 1) / 4 + (0.5 km + 0.5) / 10 = 0.375 + 0.1 hours.
    expect(estimate.hours).toBeCloseTo(0.475, 2)
  })
  it('gives nothing for a route that hardly climbs', () => {
    expect(touringEstimate(profile(Array.from({ length: 60 }, (_, i) => 500 - i * 3)))).toBeNull()
    expect(touringEstimate(profile([500, 502, 499, 503, 500]))).toBeNull()
  })
})

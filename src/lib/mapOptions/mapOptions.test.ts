import type { BearingReference as ToolkitBearingReference } from '@pgmaps/geo-toolkit/calculations/bearings'
import {
  ASPECT_SECTORS as TOOLKIT_ASPECT_SECTORS,
  DEFAULT_TERRAIN_ANALYSIS_FILTER,
  type AspectSector as ToolkitAspectSector,
  type TerrainAnalysisKind as ToolkitTerrainAnalysisKind,
} from '@pgmaps/geo-toolkit/terrain/analysis'
import { describe, expect, expectTypeOf, it } from 'vitest'

import {
  ASPECT_SECTORS,
  DEFAULT_MAP_OPTIONS,
  TERRAIN_ANALYSIS_KINDS,
  formatDistance,
  formatElevation,
  parseMapOptions,
  serializeMapOptions,
  shadeInstant,
  terrainKindUses,
  type AspectSector,
  type BearingReference,
  type MapOptions,
  type TerrainAnalysisKind,
} from './mapOptions'

describe('the toolkit types and defaults', () => {
  it('are the toolkit’s own, so the options pass to its bearings and terrain analysis as they are', () => {
    expectTypeOf<BearingReference>().toEqualTypeOf<ToolkitBearingReference>()
    expectTypeOf<AspectSector>().toEqualTypeOf<ToolkitAspectSector>()
    expectTypeOf<TerrainAnalysisKind>().toEqualTypeOf<ToolkitTerrainAnalysisKind>()
    expect(ASPECT_SECTORS).toBe(TOOLKIT_ASPECT_SECTORS)
    expect(TERRAIN_ANALYSIS_KINDS).toEqual(['slope', 'aspect', 'elevation', 'flat', 'custom', 'shade'])
  })

  it('take the filter defaults from the toolkit', () => {
    const filter = DEFAULT_TERRAIN_ANALYSIS_FILTER
    expect(DEFAULT_MAP_OPTIONS).toMatchObject({
      minElevation: filter.minElevation,
      maxElevation: filter.maxElevation,
      minSlope: filter.minSlope,
      maxSlope: filter.maxSlope,
      aspects: [...filter.aspects],
    })
  })

  it('leave the coordinate format to the app-wide store', () => {
    expect(DEFAULT_MAP_OPTIONS).not.toHaveProperty('coordinateFormat')
    expect(parseMapOptions({ coordinateFormat: 'utm' })).not.toHaveProperty('coordinateFormat')
  })
})

describe('parseMapOptions', () => {
  it('gives the defaults for nothing, junk and unreadable text', () => {
    for (const value of [undefined, null, 42, 'not json', '[1,2]', [], {}]) {
      expect(parseMapOptions(value)).toEqual(DEFAULT_MAP_OPTIONS)
    }
    expect(DEFAULT_MAP_OPTIONS).toEqual({
      units: 'metric',
      bearingReference: 'true',
      contours: true,
      terrainAnalysis: null,
      terrainOpacity: 0.6,
      minElevation: 500,
      maxElevation: 2000,
      minSlope: 35,
      maxSlope: 45,
      aspects: ['N', 'NE', 'E'],
      shadeMinutes: null,
      temperatureDisplay: 'air',
    })
  })

  it('reads the temperature display, keeping the default for anything else', () => {
    expect(parseMapOptions({ temperatureDisplay: 'feels-like' }).temperatureDisplay).toBe('feels-like')
    expect(parseMapOptions({ temperatureDisplay: 'wind chill' }).temperatureDisplay).toBe('air')
    expect(parseMapOptions({}, { ...DEFAULT_MAP_OPTIONS, temperatureDisplay: 'feels-like' }).temperatureDisplay).toBe(
      'feels-like',
    )
  })

  it('keeps valid fields and drops each bad one to its default', () => {
    const parsed = parseMapOptions({
      units: 'imperial',
      bearingReference: 'magnetic',
      contours: false,
      terrainAnalysis: 'custom',
      terrainOpacity: 0.25,
      minElevation: 800,
      maxElevation: 1500,
      minSlope: 25,
      maxSlope: 30,
      aspects: ['S'],
      shadeMinutes: 870,
      temperatureDisplay: 'feels-like',
    })
    expect(parsed).toEqual({
      units: 'imperial',
      bearingReference: 'magnetic',
      contours: false,
      terrainAnalysis: 'custom',
      terrainOpacity: 0.25,
      minElevation: 800,
      maxElevation: 1500,
      minSlope: 25,
      maxSlope: 30,
      aspects: ['S'],
      shadeMinutes: 870,
      temperatureDisplay: 'feels-like',
    })
    expect(
      parseMapOptions({
        units: 'furlongs',
        bearingReference: 'grid',
        contours: 'yes',
        terrainAnalysis: 'hillshade',
        terrainOpacity: Number.NaN,
        minElevation: '900',
        minSlope: Infinity,
        aspects: 'N',
        shadeMinutes: 'noon',
      }),
    ).toEqual(DEFAULT_MAP_OPTIONS)
  })

  it('clamps ranges, swaps a range given high to low, and orders aspects without repeats', () => {
    const parsed = parseMapOptions({
      terrainOpacity: 3,
      minElevation: 12_000,
      maxElevation: -2000,
      minSlope: 70,
      maxSlope: 20,
      aspects: ['W', 'N', 'bogus', 'W', 'SE', 7],
    })
    expect(parsed.terrainOpacity).toBe(1)
    expect([parsed.minElevation, parsed.maxElevation]).toEqual([-500, 9000])
    expect([parsed.minSlope, parsed.maxSlope]).toEqual([20, 70])
    expect(parsed.aspects).toEqual(['N', 'SE', 'W'])
    expect(parseMapOptions({ terrainOpacity: -1 }).terrainOpacity).toBe(0)
    expect(parseMapOptions({ maxSlope: 120 }).maxSlope).toBe(90)
    // One end that crosses the default other end swaps with it.
    expect(parseMapOptions({ minElevation: 2500 })).toMatchObject({ minElevation: 2000, maxElevation: 2500 })
    // An empty list is a choice (no aspect), not a missing one.
    expect(parseMapOptions({ aspects: [] }).aspects).toEqual([])
  })

  it('takes null as off and as following the present', () => {
    const withKind = parseMapOptions({ terrainAnalysis: 'slope', shadeMinutes: 5 }, DEFAULT_MAP_OPTIONS)
    expect(parseMapOptions({ terrainAnalysis: null, shadeMinutes: null }, withKind)).toMatchObject({
      terrainAnalysis: null,
      shadeMinutes: null,
    })
    expect(parseMapOptions({}, withKind)).toMatchObject({ terrainAnalysis: 'slope', shadeMinutes: 5 })
  })

  it('keeps the shade time to whole minutes of one day, and drops an older stored date', () => {
    expect(parseMapOptions({ shadeMinutes: 600.4 }).shadeMinutes).toBe(600)
    expect(parseMapOptions({ shadeMinutes: -30 }).shadeMinutes).toBe(0)
    expect(parseMapOptions({ shadeMinutes: 5000 }).shadeMinutes).toBe(1439)
    // `shadeTime` held a whole date, which kept that day's sun: it migrates to following the present.
    const stored = JSON.stringify({ terrainAnalysis: 'shade', shadeTime: 1_734_000_000_000 })
    expect(parseMapOptions(stored)).not.toHaveProperty('shadeTime')
    expect(parseMapOptions(stored)).toMatchObject({ terrainAnalysis: 'shade', shadeMinutes: null })
  })

  it('fills missing fields from given defaults, and checks the defaults too', () => {
    const page: MapOptions = { ...DEFAULT_MAP_OPTIONS, terrainAnalysis: 'slope', units: 'imperial' }
    expect(parseMapOptions({ units: 'metric' }, page)).toMatchObject({ units: 'metric', terrainAnalysis: 'slope' })
    const broken = { ...DEFAULT_MAP_OPTIONS, terrainOpacity: 9, aspects: ['E', 'E'] } as MapOptions
    expect(parseMapOptions({}, broken)).toMatchObject({ terrainOpacity: 1, aspects: ['E'] })
  })

  it('reads back what it writes, from text or a record, without sharing the aspect list', () => {
    const options: MapOptions = {
      ...DEFAULT_MAP_OPTIONS,
      units: 'imperial',
      terrainAnalysis: 'shade',
      shadeMinutes: 14 * 60,
      aspects: ['NW', 'N'],
    }
    const text = serializeMapOptions(options)
    expect(JSON.parse(text).aspects).toEqual(['N', 'NW'])
    expect(parseMapOptions(text)).toEqual({ ...options, aspects: ['N', 'NW'] })
    expect(parseMapOptions(JSON.parse(text))).toEqual(parseMapOptions(text))
    const parsed = parseMapOptions(undefined)
    parsed.aspects.push('S')
    expect(DEFAULT_MAP_OPTIONS.aspects).toEqual(['N', 'NE', 'E'])
  })
})

describe('shadeInstant', () => {
  it('puts the chosen minutes on the given day, in its local time, and follows `now` without them', () => {
    const april = new Date(2027, 3, 9, 8, 41, 27, 300)
    expect(shadeInstant({ shadeMinutes: 14 * 60 }, april)).toEqual(new Date(2027, 3, 9, 14, 0))
    expect(shadeInstant({ shadeMinutes: 0 }, april)).toEqual(new Date(2027, 3, 9, 0, 0))
    expect(shadeInstant({ shadeMinutes: 1439 }, april)).toEqual(new Date(2027, 3, 9, 23, 59))
    const following = shadeInstant({ shadeMinutes: null }, april)
    expect(following).toEqual(april)
    expect(following).not.toBe(april)
  })

  it('draws a time set in December on the day it is viewed', () => {
    const set = parseMapOptions({ shadeMinutes: 14 * 60 })
    const december = shadeInstant(set, new Date(2026, 11, 18, 9))
    const april = shadeInstant(set, new Date(2027, 3, 9, 9))
    expect([december.getMonth(), december.getHours()]).toEqual([11, 14])
    expect([april.getMonth(), april.getDate(), april.getHours()]).toEqual([3, 9, 14])
  })
})

describe('terrainKindUses', () => {
  it('names the inputs each kind reads', () => {
    expect(terrainKindUses(null)).toEqual({ elevation: false, slope: false, aspects: false, time: false })
    expect(terrainKindUses('slope')).toEqual({ elevation: false, slope: false, aspects: false, time: false })
    expect(terrainKindUses('elevation')).toEqual({ elevation: true, slope: false, aspects: false, time: false })
    expect(terrainKindUses('aspect')).toEqual({ elevation: false, slope: false, aspects: true, time: false })
    expect(terrainKindUses('custom')).toEqual({ elevation: true, slope: true, aspects: true, time: false })
    expect(terrainKindUses('shade')).toEqual({ elevation: false, slope: false, aspects: false, time: true })
  })
})

describe('formatting', () => {
  it('prints elevations in metres or feet', () => {
    expect(formatElevation(1250, 'metric')).toBe('1,250 m')
    expect(formatElevation(1250, 'imperial')).toBe('4,101 ft')
    expect(formatElevation(Number.NaN, 'metric')).toBe('')
  })

  it('prints distances in m and km, or ft and mi', () => {
    expect(formatDistance(640, 'metric')).toBe('640 m')
    expect(formatDistance(12_345, 'metric')).toBe('12.3 km')
    expect(formatDistance(100, 'imperial')).toBe('328 ft')
    expect(formatDistance(5000, 'imperial')).toBe('3.1 mi')
    expect(formatDistance(Infinity, 'imperial')).toBe('')
  })
})

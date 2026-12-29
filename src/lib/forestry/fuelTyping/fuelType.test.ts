/**
 * The fuel typing against what its sources publish: rows of the 2017 fuel typing key (Perrakis, Eade and
 * Hicks 2018, BC-X-444, Appendix 5, by row number), Table 1's mountain pine beetle stands, and the Python
 * tool's own behaviour where the two differ (`docs/research/other-forest-models.md`).
 */
import { describe, expect, it } from 'vitest'
import { fuelTypeOf, type FuelTypingInput } from './fuelType'
import type { Season } from './rules'

const YEAR = 2026

/** A vegetated, treed interior stand with nothing recorded; each case sets what it tests. */
function stand(over: Partial<FuelTypingInput> = {}): FuelTypingInput {
  return {
    COAST_INTERIOR_CD: 'I',
    BCLCS_LEVEL_1: 'V',
    BCLCS_LEVEL_2: 'T',
    BCLCS_LEVEL_3: 'U',
    BCLCS_LEVEL_4: 'TC',
    BCLCS_LEVEL_5: 'DE',
    BEC_ZONE_CODE: 'SBS',
    BEC_SUBZONE: 'mk',
    EARLIEST_NONLOGGING_DIST_TYPE: null,
    EARLIEST_NONLOGGING_DIST_YEAR: null,
    HARVEST_YEAR: null,
    CROWN_CLOSURE: 50,
    PROJ_HEIGHT_1: 20,
    PROJ_AGE_1: 80,
    VRI_LIVE_STEMS_PER_HA: 1200,
    VRI_DEAD_STEMS_PER_HA: 100,
    STAND_PERCENTAGE_DEAD: 5,
    INVENTORY_STANDARD_CD: 'V',
    NON_PRODUCTIVE_CD: null,
    LAND_COVER_CLASS_CD_1: 'TC',
    SPECIES_CD_1: 'PLI',
    SPECIES_PCT_1: 100,
    SPECIES_CD_2: null,
    SPECIES_PCT_2: null,
    SPECIES_CD_3: null,
    SPECIES_PCT_3: null,
    SPECIES_CD_4: null,
    SPECIES_PCT_4: null,
    SPECIES_CD_5: null,
    SPECIES_PCT_5: null,
    SPECIES_CD_6: null,
    SPECIES_PCT_6: null,
    ...over,
  }
}
const nonVeg = (over: Partial<FuelTypingInput> = {}) =>
  stand({
    BCLCS_LEVEL_1: 'N',
    BCLCS_LEVEL_2: 'L',
    BCLCS_LEVEL_5: null,
    SPECIES_CD_1: null,
    SPECIES_PCT_1: null,
    ...over,
  })

const type = (input: FuelTypingInput, season: Season = 'growing') => {
  const r = fuelTypeOf(input, { season, asOfYear: YEAR })
  return r.modifier === null ? r.fuelType : `${r.fuelType}/${Math.round(r.modifier)}`
}

describe('BC fuel typing (bcwft2018) against the 2017 key, BC-X-444 Appendix 5', () => {
  it.each([
    // [row, what, input, growing, dormant]
    [
      4,
      'non-vegetated, logged 0–6 years ago, coast',
      nonVeg({ HARVEST_YEAR: 2022, COAST_INTERIOR_CD: 'C' }),
      'S-3',
      'S-3',
    ],
    [5, 'non-vegetated, logged 0–6 years ago, interior', nonVeg({ HARVEST_YEAR: 2022 }), 'S-1', 'S-1'],
    [
      7,
      'non-vegetated, logged 7–24 years ago, ICH',
      nonVeg({ HARVEST_YEAR: 2010, BEC_ZONE_CODE: 'ICH' }),
      'D-2',
      'D-1',
    ],
    [8, 'non-vegetated, logged 7–24 years ago, dry', nonVeg({ HARVEST_YEAR: 2010 }), 'O-1b', 'O-1a'],
    [
      12,
      'logged 25+ years ago, CWH dry',
      nonVeg({ HARVEST_YEAR: 1990, BEC_ZONE_CODE: 'CWH', BEC_SUBZONE: 'ds' }),
      'M-2/40',
      'M-1/40',
    ],
    [
      13,
      'logged 25+ years ago, CWH wet',
      nonVeg({ HARVEST_YEAR: 1990, BEC_ZONE_CODE: 'CWH', BEC_SUBZONE: 'vm' }),
      'C-5',
      'C-5',
    ],
    [16, 'logged 25+ years ago, SBS', nonVeg({ HARVEST_YEAR: 1990 }), 'C-3', 'C-3'],
    [
      19,
      'logged 25+ years ago, IDF dry',
      nonVeg({ HARVEST_YEAR: 1990, BEC_ZONE_CODE: 'IDF', BEC_SUBZONE: 'dk' }),
      'C-7',
      'C-7',
    ],
    [
      31,
      'non-vegetated, burned 0–3 years ago',
      nonVeg({ EARLIEST_NONLOGGING_DIST_TYPE: 'B', EARLIEST_NONLOGGING_DIST_YEAR: 2024 }),
      'N',
      'N',
    ],
    [
      32,
      'non-vegetated, burned 4–6 years ago',
      nonVeg({ EARLIEST_NONLOGGING_DIST_TYPE: 'BE', EARLIEST_NONLOGGING_DIST_YEAR: 2021 }),
      'D-2',
      'D-1',
    ],
    [
      39,
      'bare land with trees, wet BEC',
      nonVeg({ BEC_ZONE_CODE: 'CWH', BEC_SUBZONE: 'vm', SPECIES_CD_1: 'HW' }),
      'D-2',
      'D-1',
    ],
    [40, 'bare land with trees, dry BEC', nonVeg({ SPECIES_CD_1: 'PLI' }), 'O-1b', 'O-1a'],
    [41, 'bare land, no trees', nonVeg(), 'N', 'N'],
    [
      49,
      'treed, conifer, closed, burned 0–3 years ago',
      stand({ EARLIEST_NONLOGGING_DIST_TYPE: 'B', EARLIEST_NONLOGGING_DIST_YEAR: 2025 }),
      'N',
      'N',
    ],
    [
      50,
      'treed, conifer, closed, burned 4–6 years ago',
      stand({ EARLIEST_NONLOGGING_DIST_TYPE: 'B', EARLIEST_NONLOGGING_DIST_YEAR: 2021 }),
      'D-2',
      'D-1',
    ],
    [64, 'pure pine logged within 7 years', stand({ HARVEST_YEAR: 2021 }), 'S-1', 'S-1'],
    [65, 'pure pine, sparse, dry BEC', stand({ BCLCS_LEVEL_5: 'SP' }), 'C-7', 'C-7'],
    [67, 'pure pine under 4 m', stand({ PROJ_HEIGHT_1: 3 }), 'O-1b', 'O-1a'],
    [69, 'pure pine 4–12 m, overstocked', stand({ PROJ_HEIGHT_1: 8, VRI_LIVE_STEMS_PER_HA: 9000 }), 'C-4', 'C-4'],
    [70, 'pure pine 4–12 m, stocked', stand({ PROJ_HEIGHT_1: 8 }), 'C-3', 'C-3'],
    [
      73,
      'pure pine over 12 m, crown closure under 40, IDF',
      stand({ CROWN_CLOSURE: 30, BEC_ZONE_CODE: 'IDF', BEC_SUBZONE: 'dk' }),
      'C-7',
      'C-7',
    ],
    [75, 'pure pine over 12 m, crown closure under 40, SBS', stand({ CROWN_CLOSURE: 30 }), 'C-3', 'C-3'],
    [86, 'pure pine, closed, no beetle', stand(), 'C-3', 'C-3'],
    [
      128,
      'pure Douglas-fir 4–12 m, closed, dry BEC',
      stand({ SPECIES_CD_1: 'FDI', PROJ_HEIGHT_1: 10, CROWN_CLOSURE: 60, BEC_ZONE_CODE: 'IDF', BEC_SUBZONE: 'dk' }),
      'C-3',
      'C-3',
    ],
    [
      131,
      'pure Douglas-fir over 12 m, closed, dry BEC',
      stand({ SPECIES_CD_1: 'FDI', CROWN_CLOSURE: 60, BEC_ZONE_CODE: 'IDF', BEC_SUBZONE: 'dk' }),
      'C-7',
      'C-7',
    ],
    [
      134,
      'pure Douglas-fir, crown closure 26–55, interior',
      stand({ SPECIES_CD_1: 'FDI', BEC_ZONE_CODE: 'IDF', BEC_SUBZONE: 'dk' }),
      'C-7',
      'C-7',
    ],
    [
      134,
      'pure Douglas-fir, crown closure missing (the key: "26–55 (or Null)")',
      stand({ SPECIES_CD_1: 'FDI', CROWN_CLOSURE: null, BEC_ZONE_CODE: 'IDF', BEC_SUBZONE: 'dk' }),
      'C-7',
      'C-7',
    ],
    [
      137,
      'pure Douglas-fir, crown closure under 26, interior',
      stand({ SPECIES_CD_1: 'FDI', CROWN_CLOSURE: 20, BEC_ZONE_CODE: 'IDF', BEC_SUBZONE: 'dk' }),
      'O-1b',
      'O-1a',
    ],
    [143, 'pure Engelmann spruce, dense', stand({ SPECIES_CD_1: 'SE' }), 'C-2', 'C-2'],
    [144, 'pure Engelmann spruce, open', stand({ SPECIES_CD_1: 'SE', BCLCS_LEVEL_5: 'OP' }), 'C-3', 'C-3'],
    [153, 'pure black or white spruce, dense', stand({ SPECIES_CD_1: 'SW' }), 'C-2', 'C-2'],
    [
      155,
      'pure black spruce, sparse, BWBS',
      stand({ SPECIES_CD_1: 'SB', BCLCS_LEVEL_5: 'SP', BEC_ZONE_CODE: 'BWBS', BEC_SUBZONE: 'mw' }),
      'C-1',
      'C-1',
    ],
    [
      156,
      'pure white spruce, sparse, elsewhere',
      stand({ SPECIES_CD_1: 'SW', BCLCS_LEVEL_5: 'SP' }),
      'M-2/30',
      'M-1/30',
    ],
    [
      170,
      'pure hybrid spruce over 4 m, open, interior',
      stand({ SPECIES_CD_1: 'SX', BCLCS_LEVEL_5: 'OP' }),
      'C-3',
      'C-3',
    ],
    [171, 'pure hybrid spruce over 4 m, dense, interior', stand({ SPECIES_CD_1: 'SX' }), 'C-2', 'C-2'],
    [189, 'pure subalpine fir, sparse', stand({ SPECIES_CD_1: 'BL', BCLCS_LEVEL_5: 'SP' }), 'C-7', 'C-7'],
    [193, 'pure aspen', stand({ SPECIES_CD_1: 'AT' }), 'D-2', 'D-1'],
    [
      195,
      'mixed deciduous, 20% conifer or less',
      stand({
        SPECIES_CD_1: 'AT',
        SPECIES_PCT_1: 70,
        SPECIES_CD_2: 'EP',
        SPECIES_PCT_2: 15,
        SPECIES_CD_3: 'SX',
        SPECIES_PCT_3: 15,
      }),
      'D-2',
      'D-1',
    ],
    [
      200,
      '21–40% conifer, spruce leads the conifers',
      stand({ SPECIES_CD_1: 'AT', SPECIES_PCT_1: 70, SPECIES_CD_2: 'SW', SPECIES_PCT_2: 30 }),
      'M-2/30',
      'M-1/30',
    ],
    [
      206,
      '21–40% conifer, pine leads, not sparse',
      stand({ SPECIES_CD_1: 'AT', SPECIES_PCT_1: 70, SPECIES_CD_2: 'PLI', SPECIES_PCT_2: 30 }),
      'M-2/21',
      'M-1/21',
    ],
    [
      212,
      '41–65% conifer, pine leads, open',
      stand({ SPECIES_CD_1: 'PLI', SPECIES_PCT_1: 50, SPECIES_CD_2: 'AT', SPECIES_PCT_2: 50, BCLCS_LEVEL_5: 'OP' }),
      'M-2/35',
      'M-1/35',
    ],
    [
      223,
      '41–65% conifer, black or white spruce',
      stand({ SPECIES_CD_1: 'AT', SPECIES_PCT_1: 50, SPECIES_CD_2: 'SW', SPECIES_PCT_2: 50 }),
      'M-2/50',
      'M-1/50',
    ],
    [
      255,
      '66–80% conifer, black or white spruce',
      stand({ SPECIES_CD_1: 'SW', SPECIES_PCT_1: 70, SPECIES_CD_2: 'AT', SPECIES_PCT_2: 30 }),
      'M-2/70',
      'M-1/70',
    ],
  ] as const)('row %i: %s', (_row, _what, input, growing, dormant) => {
    expect(type(input, 'growing')).toBe(growing)
    expect(type(input, 'dormant')).toBe(dormant)
  })
})

describe('where the 2018 code departs from the 2017 key (the port follows the code)', () => {
  it.each([
    [190, 'pure subalpine fir, not sparse: key C-3, code C-5', stand({ SPECIES_CD_1: 'BL' }), 'C-5'],
    [187, 'pure amabilis fir: key M-2 40%, code M-2 30%', stand({ SPECIES_CD_1: 'BA' }), 'M-2/30'],
    [42, 'non-vegetated water (level 2 W): key W, code N', nonVeg({ BCLCS_LEVEL_2: 'W' }), 'N'],
  ] as const)('row %i: %s', (_row, _what, input, expected) => {
    expect(type(input)).toBe(expected)
  })
})

describe('mountain pine beetle stands, BC-X-444 Table 1 (pure lodgepole pine, closed, over 12 m)', () => {
  const beetle = (dead: number, yearsSince: number, level5 = 'DE') =>
    stand({
      BCLCS_LEVEL_5: level5,
      EARLIEST_NONLOGGING_DIST_TYPE: 'IBM',
      EARLIEST_NONLOGGING_DIST_YEAR: YEAR - yearsSince,
      STAND_PERCENTAGE_DEAD: dead,
    })
  it.each([
    [10, 3, 'C-3'],
    [40, 3, 'C-2'],
    [70, 3, 'M-3/65'],
    [10, 8, 'C-3'],
    [40, 8, 'C-3'],
    [70, 8, 'C-2'],
  ] as const)('%i%% dead, %i years since attack → %s', (dead, years, expected) => {
    expect(type(beetle(dead, years))).toBe(expected)
    expect(type(beetle(dead, years, 'OP'))).toBe(expected)
  })
})

describe('what the port adds and keeps', () => {
  it('names the Python line each answer comes from', () => {
    expect(fuelTypeOf(stand(), { season: 'growing', asOfYear: YEAR })).toMatchObject({
      fuelType: 'C-3',
      rowRef: expect.any(Number),
      error: null,
    })
  })

  it('reports what a decision was reached without, and returns the tool’s own error codes', () => {
    const noHeight = fuelTypeOf(stand({ PROJ_HEIGHT_1: null }), { season: 'growing', asOfYear: YEAR })
    expect(noHeight.missing).toContain('PROJ_HEIGHT_1')
    expect(fuelTypeOf(stand({ SPECIES_PCT_1: 0 }), { season: 'growing', asOfYear: YEAR }).error).toBe(
      'VegForestNoBurn_Species-ERROR',
    )
    expect(fuelTypeOf(stand({ BEC_SUBZONE: null }), { season: 'growing', asOfYear: YEAR }).error).toMatch(
      /^FuelTyping-Error/,
    )
  })

  it('counts harvest and disturbance years to the year it is given, not the clock', () => {
    const logged = stand({ HARVEST_YEAR: 2018 })
    expect(type(logged)).toBe('C-3')
    expect(fuelTypeOf(logged, { season: 'growing', asOfYear: 2022 }).fuelType).toBe('S-1')
  })
})

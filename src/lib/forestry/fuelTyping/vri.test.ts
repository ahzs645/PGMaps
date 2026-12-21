import { describe, expect, it } from 'vitest'
import { fuelTypeOf } from './fuelType'
import { boundsPolygon, summarizeFuelTypes, typeStands } from './summary'
import { vriFuelTypingInput } from './vri'

/** A polygon as DataBC's WFS returns it (FEATURE_ID 17418653, SBS dw near Prince George, read 20 December 2026). */
const BEETLE_STAND = {
  FEATURE_ID: 17418653,
  INVENTORY_STANDARD_CD: 'V',
  NON_PRODUCTIVE_CD: null,
  COAST_INTERIOR_CD: 'I',
  BCLCS_LEVEL_1: 'V',
  BCLCS_LEVEL_2: 'T',
  BCLCS_LEVEL_3: 'U',
  BCLCS_LEVEL_4: 'TC',
  BCLCS_LEVEL_5: 'SP',
  LAND_COVER_CLASS_CD_1: 'TC',
  BEC_ZONE_CODE: 'SBS',
  BEC_SUBZONE: 'dw',
  EARLIEST_NONLOGGING_DIST_TYPE: 'IBM',
  EARLIEST_NONLOGGING_DIST_DATE: '2015-01-01Z',
  STAND_PERCENTAGE_DEAD: 45,
  HARVEST_DATE: null,
  CROWN_CLOSURE: 25,
  VRI_LIVE_STEMS_PER_HA: 528,
  VRI_DEAD_STEMS_PER_HA: 200,
  SPECIES_CD_1: 'PLI',
  SPECIES_PCT_1: 40,
  SPECIES_CD_2: 'SX',
  SPECIES_PCT_2: 30,
  SPECIES_CD_3: 'BL',
  SPECIES_PCT_3: 15,
  PROJ_AGE_1: 50,
  PROJ_HEIGHT_1: 16.7,
}

describe('VRI polygons as fuel typing input', () => {
  it('reads DataBC’s dates as years and its text codes as numbers', () => {
    const input = vriFuelTypingInput({ ...BEETLE_STAND, HARVEST_DATE: '2010-10-31Z', NON_PRODUCTIVE_CD: '35' })
    expect(input).toMatchObject({ EARLIEST_NONLOGGING_DIST_YEAR: 2015, HARVEST_YEAR: 2010, NON_PRODUCTIVE_CD: 35 })
    expect(input.SPECIES_CD_4).toBeNull()
  })

  it('types a sparse mixed pine stand 85% conifer, pine leading with spruce second, as C-7', () => {
    // bcwft2018 lines 1208–1220: Sp.1 pine, not logged, sparse, interior SBS.
    expect(fuelTypeOf(vriFuelTypingInput(BEETLE_STAND), { season: 'growing', asOfYear: 2026 })).toMatchObject({
      fuelType: 'C-7',
      error: null,
    })
  })
})

describe('fuel types over an area', () => {
  const square = (w: number, s: number, size: number) => boundsPolygon([w, s, w + size, s + size])
  it('sums hectares by fuel type inside the area, clipped, largest first', () => {
    const stands = typeStands(
      [
        { geometry: square(-122.8, 53.9, 0.01), properties: { ...BEETLE_STAND, FEATURE_ID: 1 } },
        { geometry: square(-122.79, 53.9, 0.01), properties: { ...BEETLE_STAND, FEATURE_ID: 2, BCLCS_LEVEL_5: 'DE' } },
        { geometry: square(-122.81, 53.9, 0.01), properties: { ...BEETLE_STAND, FEATURE_ID: 3, BEC_SUBZONE: null } },
      ],
      { season: 'growing', asOfYear: 2026 },
    )
    // The area takes the first square whole, the left half of the second and the right quarter of the third.
    const summary = summarizeFuelTypes(boundsPolygon([-122.8025, 53.9, -122.785, 53.91]), stands)
    const ha = Object.fromEntries(summary.byType.map((t) => [t.key, t.areaHa]))
    expect(summary.byType.map((t) => t.key)).toEqual(['C-7', 'C-3', 'FuelTyping-Error'])
    expect(ha['C-3'] / ha['C-7']).toBeCloseTo(0.5, 2)
    expect(summary.byType.find((t) => t.key === 'FuelTyping-Error')?.isError).toBe(true)
    expect(ha['FuelTyping-Error'] / ha['C-7']).toBeCloseTo(0.25, 2)
    expect(summary.coveredHa).toBeCloseTo(summary.areaHa, 1)
  })
})

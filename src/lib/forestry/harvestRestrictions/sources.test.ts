import { describe, expect, it } from 'vitest'
import { HARVEST_CLASS_NAMES, HARVEST_RESTRICTION_SOURCES, isWfsSource, LAND_BASE_ALIAS } from './sources'

describe('the ported sources.json', () => {
  it('holds the 48 entries in order, ranked by position', () => {
    expect(HARVEST_RESTRICTION_SOURCES).toHaveLength(48)
    expect(HARVEST_RESTRICTION_SOURCES.map((s) => s.rank)).toEqual(Array.from({ length: 48 }, (_, i) => i + 1))
    expect(new Set(HARVEST_RESTRICTION_SOURCES.map((s) => s.alias)).size).toBe(48)
  })

  it('has six classes, never a class out of order: a higher rank never restricts more', () => {
    const counts = [1, 2, 3, 4, 5, 6].map((c) => HARVEST_RESTRICTION_SOURCES.filter((s) => s.classRank === c).length)
    expect(counts).toEqual([8, 13, 10, 10, 6, 1])
    const classes = HARVEST_RESTRICTION_SOURCES.map((s) => s.classRank)
    expect(classes).toEqual([...classes].sort((a, b) => a - b))
    expect(Object.values(HARVEST_CLASS_NAMES)).toEqual([
      'Protected',
      'Prohibited',
      'High Restricted',
      'Medium Restricted',
      'Low Restricted',
      'No Special Restriction',
    ])
  })

  it('reads 41 entries from DataBC and names the 7 file sources, the land base last', () => {
    const wfs = HARVEST_RESTRICTION_SOURCES.filter(isWfsSource)
    expect(wfs).toHaveLength(41)
    expect(new Set(wfs.map((s) => s.layer)).size).toBe(22)
    expect(
      wfs.every((s) => /^WHSE_[A-Z_]+\.[A-Z0-9_]+$/.test(s.layer) && /^(SHAPE|GEOMETRY)$/.test(s.geometryField)),
    ).toBe(true)
    const files = HARVEST_RESTRICTION_SOURCES.filter((s) => !isWfsSource(s)).map((s) => s.alias)
    expect(files).toEqual([
      'crd_water_supply_area',
      'gvrd_water_supply_area',
      'migratory_bird_sanctuaries',
      'national_wildlife_area',
      'great_bear_fisheries_watersheds',
      'great_bear_grizzly_class2',
      LAND_BASE_ALIAS,
    ])
  })

  it('keeps the source’s queries word for word', () => {
    const wha = HARVEST_RESTRICTION_SOURCES.find((s) => s.alias === 'wha_no_harvest')!
    expect(wha.query).toBe(
      "(TIMBER_HARVEST_CODE = 'NO HARVEST ZONE' AND FEATURE_NOTES NOT LIKE '%not a legal boundary%') OR(TIMBER_HARVEST_CODE = 'NO HARVEST ZONE' AND FEATURE_NOTES IS NULL)",
    )
    const rec = HARVEST_RESTRICTION_SOURCES.find((s) => s.alias === 'for_rec_site')!
    expect(rec.query).toContain("PROJECT_TYPE in ('Recreation Site', 'Recreation Trail','Recreation Reserve'")
    expect(HARVEST_RESTRICTION_SOURCES.find((s) => s.alias === 'ogma_nonlegal')!.nameField).toBeNull()
  })
})

describe('amended queries', () => {
  it('asks for the recreation sites in both spellings, keeping the source’s query on record', () => {
    const rec = HARVEST_RESTRICTION_SOURCES.find((s) => s.alias === 'for_rec_site')!
    expect(rec.amended?.sourceQuery).toBe(
      "PROJECT_TYPE in ('Recreation Site', 'Recreation Trail','Recreation Reserve', 'Interpretative Forest') and FILE_STATUS_CODE = 'HI' and RETIREMENT_DATE IS NULL",
    )
    for (const t of ['Recreation Site', 'Recreation site', 'Recreation reserve', 'Interpretive forest'])
      expect(rec.query).toContain(`'${t}'`)
    expect(HARVEST_RESTRICTION_SOURCES.filter((s) => s.amended).map((s) => s.alias)).toEqual(['for_rec_site'])
  })
})

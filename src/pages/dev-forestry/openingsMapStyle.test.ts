import { describe, expect, it } from 'vitest'
import { HARVEST_AGE_COLORS } from '@/lib/forestry/bcHarvest'
import type { AreaSymbol } from '@/lib/mapSheet/symbols'
import {
  ageRamp,
  DEFAULT_OPENINGS_MAP_OPTIONS,
  isDefaultOpeningsOptions,
  openingGroups,
  openingsOptionsKey,
  openingsOptionsSummary,
  parseAgeBreaks,
  type MapOpening,
  type OpeningsMapOptions,
  type OpeningsMapStyle,
} from './openingsMapStyle'

const BASE: AreaSymbol = {
  kind: 'area',
  label: 'Existing opening',
  fill: '#123456',
  fillOpacity: 0.35,
  outline: [
    { color: '#ffffff', width: 2.2, join: 'round' },
    { color: '#123456', width: 1.3, join: 'round' },
  ],
}
const square = {
  type: 'Polygon' as const,
  coordinates: [
    [
      [0, 0],
      [1, 0],
      [1, 1],
      [0, 0],
    ],
  ],
}
const opening = (name: string, harvestYear: number | null, counted = true): MapOpening => ({
  name,
  geometry: square,
  harvestYear,
  counted,
})
// Made-up openings against a 2026 assessment with a 20-year green-up age.
const OPENINGS = [
  opening('a', 2024),
  opening('b', 2016),
  opening('c', 2006),
  opening('d', 2005, false),
  opening('e', 1990, false),
  opening('f', null),
]
const context = { referenceYear: 2026, greenUpAgeYears: 20 }
const style = (patch: Partial<OpeningsMapOptions>): OpeningsMapStyle => ({
  options: { ...DEFAULT_OPENINGS_MAP_OPTIONS, ...patch },
  context,
})
const names = (groups: ReturnType<typeof openingGroups>) =>
  groups.map((group) => [group.symbol.label, group.openings.map((o) => o.name).join('')])

describe('openingGroups', () => {
  it('draws every opening in the map’s own symbol by default, as before, and none on the figure page', () => {
    for (const given of [undefined, style({})]) {
      const groups = openingGroups(OPENINGS, BASE, 'overview', given)
      expect(groups).toHaveLength(1)
      expect(groups[0].symbol).toBe(BASE)
      expect(groups[0].openings).toHaveLength(OPENINGS.length)
      expect(openingGroups(OPENINGS, BASE, 'figure-location', given)).toEqual([])
    }
    expect(isDefaultOpeningsOptions(DEFAULT_OPENINGS_MAP_OPTIONS)).toBe(true)
    expect(openingsOptionsKey(style({}))).toBe('')
  })

  it('leaves a map the style is not set on as it was', () => {
    const groups = openingGroups(OPENINGS, BASE, 'location', style({ colouring: 'age-classes', maps: ['overview'] }))
    expect(groups.map((g) => g.symbol)).toEqual([BASE])
  })

  it('colours by the road designer’s age classes, youngest first, with undated openings in grey last', () => {
    const groups = openingGroups(OPENINGS, BASE, 'overview', style({ colouring: 'age-classes' }))
    expect(names(groups)).toEqual([
      ['Opening harvested 0–10 years before 2026', 'ab'],
      ['Opening harvested 11–30 years before 2026', 'cd'],
      ['Opening harvested over 30 years before 2026', 'e'],
      ['Existing opening, harvest year not recorded', 'f'],
    ])
    expect(groups.map((g) => g.symbol.fill)).toEqual([
      HARVEST_AGE_COLORS.recent,
      HARVEST_AGE_COLORS.medium,
      HARVEST_AGE_COLORS.older,
      HARVEST_AGE_COLORS.unknown,
    ])
    // The white halo stays; the coloured outline takes the class colour.
    expect(groups[0].symbol.outline.map((layer) => layer.color)).toEqual(['#ffffff', HARVEST_AGE_COLORS.recent])
  })

  it('splits at the green-up age the way the run does: an opening exactly that old has greened up', () => {
    const groups = openingGroups(OPENINGS, BASE, 'overview', style({ colouring: 'green-up', unknownYear: 'hide' }))
    expect(names(groups)).toEqual([
      ['Opening harvested 2007–2026 (within the 20-year green-up age)', 'ab'],
      ['Opening harvested 2006 or earlier (past the green-up age)', 'cde'],
    ])
  })

  it('colours by whether line c counts the opening, undated openings included', () => {
    const groups = openingGroups(OPENINGS, BASE, 'overview', style({ colouring: 'counted' }))
    expect(names(groups)).toEqual([
      ['Opening still counted in line c', 'abcf'],
      ['Opening greened up (not counted)', 'de'],
    ])
  })

  it('classes at typed ages on a young-to-old ramp', () => {
    const groups = openingGroups(OPENINGS, BASE, 'overview', style({ colouring: 'breaks', breaks: [5, 25] }))
    expect(names(groups)).toEqual([
      ['Opening harvested 0–5 years before 2026', 'a'],
      ['Opening harvested 6–25 years before 2026', 'bcd'],
      ['Opening harvested over 25 years before 2026', 'e'],
      ['Existing opening, harvest year not recorded', 'f'],
    ])
    expect(groups.slice(0, 3).map((g) => g.symbol.fill)).toEqual(ageRamp(3))
    expect(ageRamp(3)).toEqual([HARVEST_AGE_COLORS.recent, HARVEST_AGE_COLORS.medium, HARVEST_AGE_COLORS.older])
  })

  it('keeps one colour past a cut-off and says the cut-off in the legend', () => {
    expect(names(openingGroups(OPENINGS, BASE, 'sheet', style({ cutoff: { kind: 'year', year: 2010 } })))).toEqual([
      ['Existing opening, harvested 2010 or later', 'ab'],
      ['Existing opening, harvest year not recorded', 'f'],
    ])
    expect(
      names(openingGroups(OPENINGS, BASE, 'sheet', style({ cutoff: { kind: 'age', years: 10 }, unknownYear: 'hide' }))),
    ).toEqual([['Existing opening, harvested 2016 or later', 'ab']])
    expect(names(openingGroups(OPENINGS, BASE, 'sheet', style({ cutoff: { kind: 'green-up' } })))[0]).toEqual([
      'Existing opening, harvested 2007 or later (within the 20-year green-up age)',
      'ab',
    ])
    expect(names(openingGroups(OPENINGS, BASE, 'sheet', style({ cutoff: { kind: 'counted' } })))).toEqual([
      ['Existing opening, still counted in line c', 'abcf'],
    ])
  })

  it('filters and colours together', () => {
    const groups = openingGroups(
      OPENINGS,
      BASE,
      'overview',
      style({ colouring: 'age-classes', cutoff: { kind: 'year', year: 2000 }, unknownYear: 'hide' }),
    )
    expect(names(groups)).toEqual([
      ['Opening harvested 0–10 years before 2026', 'ab'],
      ['Opening harvested 11–30 years before 2026', 'cd'],
    ])
  })

  it('says when undated openings were left out of a colouring that needs no year', () => {
    expect(names(openingGroups(OPENINGS, BASE, 'overview', style({ unknownYear: 'hide' })))).toEqual([
      ['Existing opening (harvest year recorded)', 'abcde'],
    ])
  })

  it('names a harvest year after the assessment year in the grey row', () => {
    const groups = openingGroups([opening('later', 2030)], BASE, 'overview', style({ colouring: 'age-classes' }))
    expect(names(groups)).toEqual([['Existing opening, harvest year not recorded or after 2026', 'later']])
  })

  it('draws on the figure page’s location map only when chosen', () => {
    const groups = openingGroups(OPENINGS, BASE, 'figure-location', style({ maps: ['figure-location'] }))
    expect(groups).toHaveLength(1)
    expect(groups[0].openings).toHaveLength(OPENINGS.length)
  })
})

describe('parseAgeBreaks', () => {
  it('reads ages youngest first and refuses the rest', () => {
    expect(parseAgeBreaks('5, 10 20')).toEqual({ breaks: [5, 10, 20] })
    expect(parseAgeBreaks('')).toHaveProperty('error')
    expect(parseAgeBreaks('10, 5')).toHaveProperty('error')
    expect(parseAgeBreaks('2.5')).toHaveProperty('error')
    expect(parseAgeBreaks('0')).toHaveProperty('error')
    expect(parseAgeBreaks('1 2 3 4 5 6 7')).toHaveProperty('error')
  })
})

describe('openingsOptionsSummary', () => {
  it('names the colouring, the cut-off and the maps', () => {
    expect(
      openingsOptionsSummary(
        {
          ...DEFAULT_OPENINGS_MAP_OPTIONS,
          colouring: 'age-classes',
          cutoff: { kind: 'year', year: 2000 },
          maps: ['overview'],
        },
        context,
      ),
    ).toBe('By age: 0–10, 11–30, over 30 years; only openings harvested 2000 or later; on the overview map')
  })
})

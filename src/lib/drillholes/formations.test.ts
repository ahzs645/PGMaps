import { describe, expect, it } from 'vitest'
import { dictionaryOf, entryOf, groupOf, matchLog, matchOf, tally, toldAsUnits } from './formations'
import type { MappedUnit } from './mapped'

const mapped = (name: string, rock: string, oldest: number, youngest: number, about = ''): MappedUnit => ({
  name,
  rock,
  oldest,
  youngest,
  about,
  age: '',
})
const map = [
  mapped('Upper Group - Alder Formation', 'coarse clastic sedimentary rocks', 120, 110, 'sandstone and coal'),
  mapped('Birch Formation', 'mudstone, siltstone, shale', 160, 145),
  mapped('Cedar Group', 'undivided volcanic rocks', 220, 200),
  mapped('Unnamed', 'granodioritic intrusive rocks', 90, 80),
  mapped('Unnamed', 'dioritic intrusive rocks', 170, 160),
]
const units = dictionaryOf([...map, map[0]])
const here = entryOf(units, map[0])
const match = (unit: string, group: number) => matchOf({ unit, group }, here, units)

describe('matching logs to formations', () => {
  it('takes one entry for each unit, by its narrowest name', () => {
    expect(units.map(({ name }) => name)).toEqual([
      'Alder Formation',
      'Birch Formation',
      'Cedar Group',
      'Unnamed granodioritic intrusive rocks',
      'Unnamed dioritic intrusive rocks',
    ])
    expect(units[0].words).toEqual(['alder'])
    expect(entryOf(units, null)).toBeNull()
  })
  it('is sure of a unit the log names', () => {
    expect(match('Shale of the BIRCH formation', 2)).toMatchObject({ name: 'Birch Formation', confidence: 'high' })
  })
  it('is fairly sure of the mapped unit where the rock fits, and less so of an older one', () => {
    expect(match('Sandstone, grey', 2)).toMatchObject({ name: 'Alder Formation', confidence: 'medium' })
    expect(match('Andesite tuff', 3)).toMatchObject({ name: 'Cedar Group', confidence: 'low' })
    expect(match('Broken rock', 1)).toMatchObject({ name: 'Alder Formation', confidence: 'low' })
    // Two intrusions are mapped nearby.
    expect(match('Granodiorite', 4)).toBeNull()
  })
  it('gives no unit to what cuts across them, or says nothing', () => {
    for (const [unit, group] of [
      ['Felsic dyke', 4],
      ['Fault gouge', 6],
      ['Lost core', 1],
      ['', 2],
    ] as const)
      expect(match(unit, group)).toBeNull()
  })
  it('tells loose ground by what it is made of', () => {
    expect(match('Hardpan', 0)).toMatchObject({ name: 'Till', side: 'loose', confidence: 'high' })
    expect(match('clay with boulders', 0)).toMatchObject({ name: 'Till', confidence: 'low' })
    expect(match('blue clay', 0)).toMatchObject({ name: 'Lake clay and silt', confidence: 'medium' })
    expect(match('coarse sand & gravel', 0)).toMatchObject({ name: 'Sand and gravel', confidence: 'medium' })
    expect(match('Overburden', 0)).toBeNull()
  })
  it('groups a driller’s words', () => {
    expect(['blue clay', 'sandstone', 'granite', 'basalt', 'schist', 'bedrock'].map(groupOf)).toEqual([
      0, 2, 4, 3, 5, 1,
    ])
  })
  it('tells a log as units, keeping the thickest of a deposit that comes again', () => {
    const log = [
      { from: 0, to: 2, group: 0, unit: 'sand' },
      { from: 2, to: 5, group: 0, unit: 'clay' },
      { from: 5, to: 9, group: 0, unit: 'gravel' },
      { from: 9, to: 20, group: 2, unit: 'sandstone' },
      { from: 20, to: 24, group: 4, unit: 'granodiorite' },
    ]
    const matches = matchLog(log, here, units)
    const told = toldAsUnits({ log, assays: [] }, matches)
    expect(told.log.map(({ unit }) => unit)).toEqual([
      '',
      'Lake clay and silt',
      'Sand and gravel',
      'Alder Formation',
      '',
    ])
    expect(tally([{ log, matches }])).toEqual({ high: 0, medium: 20, low: 0, none: 4 })
  })
})

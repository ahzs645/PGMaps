import { describe, expect, it } from 'vitest'
import { exampleStudy } from '@/lib/goldflow/study'
import {
  bedCases,
  edgesOf,
  firstDay,
  grainDefaults,
  readSettings,
  settingsText,
  sourcesOf,
  spellsOf,
  startsOf,
  storageDefaults,
  storageOptions,
  temperatureCases,
  temperatureProblem,
  zoneDefaults,
} from './settings'

const study = exampleStudy()
const [grains, storage, zones] = [grainDefaults(study), storageDefaults(study), zoneDefaults()]
const { length } = study.network

describe('saved settings', () => {
  it('read back as they were saved', () => {
    const changed = { ...grains, count: 700, deposition: !grains.deposition }
    const cracked = { ...storage, repeats: 4, cracks: { ...storage.cracks, on: true } }
    const moved = { ...zones, follow: 9, moved: [0, 100, 250.5, length] }
    const all = { grains: changed, storage: { ...cracked, start: 'spread' as const }, zones: moved }
    expect(readSettings(settingsText(study, all), study)).toEqual(all)
  })

  it('keep to what the page allows, and to what this study has', () => {
    const text = settingsText(study, {
      grains: { ...grains, count: 1e9, minutes: 'long' as unknown as number },
      storage: {
        ...storage,
        repeats: 900,
        season: 'elsewhere',
        stone: 'elsewhere',
        start: 'moon' as 'top',
        startTo: 1e9,
      },
      zones: { ...zones, moved: [0, 300, 200, length] },
    })
    const read = readSettings(text, study)
    expect(read.grains).toMatchObject({ count: 10000, minutes: grains.minutes })
    expect(read.storage).toMatchObject({
      repeats: 6,
      season: storage.season,
      stone: storage.stone,
      start: 'top',
      startTo: length,
    })
    // Edges out of order, or cut for another creek, are left out.
    expect(read.zones).toEqual(zones)
    const other = settingsText(study, { grains, storage, zones: { ...zones, moved: [0, 5000] } })
    expect(readSettings(other, study).zones.moved).toBeNull()
  })

  it('open from before there were zones or a start to choose', () => {
    const old = JSON.stringify({ format: 'pgmaps-goldflow-settings', grains: {}, storage: { repeats: 3 } })
    expect(readSettings(old, study)).toEqual({ grains, storage: { ...storage, repeats: 3 }, zones })
  })

  it('refuse any other file', () => {
    expect(() => readSettings('{"a":1}', study)).toThrow(/not a settings file/)
    expect(() => readSettings('nonsense', study)).toThrow(/not a settings file/)
  })
})

describe('a storage run', () => {
  const years = study.seasons.at(-1)!

  it('starts grains where it is told', () => {
    const { stem, station } = study.network
    expect(sourcesOf(study, storage)).toEqual([stem[0]])
    expect(sourcesOf(study, { ...storage, start: 'spread' })).toEqual(stem)
    const some = sourcesOf(study, { ...storage, start: 'stretch', startFrom: 300, startTo: 200 })
    expect(some.length).toBeGreaterThan(3)
    for (const reach of some) expect(station[reach] >= 200 && station[reach] < 300).toBe(true)
    // Too short a stretch to hold a reach's start is the reach it lies in.
    expect(sourcesOf(study, { ...storage, start: 'stretch', startFrom: 1, startTo: 2 })).toEqual([stem[0]])
  })

  it('runs years in order once, whatever the repeats', () => {
    const { days, renew } = storageOptions(study, grains, { ...storage, repeats: 4 }, years, null)
    expect(days).toHaveLength(105)
    expect(renew).toHaveLength(2)
    expect(startsOf(study.seasons[0], { ...storage, repeats: 3 })).toEqual([0, 35, 70])
    const stayed = days.map((_, day) => (day < 40 ? null : 200 - day))
    const spells = spellsOf(years, storage, days, stayed, 40)
    expect(spells.map(({ short, left }) => [short, left])).toEqual([
      ['2001', null],
      ['2002', 131],
      ['2003', 96],
    ])
    expect(spells[2].peak).toBeGreaterThan(spells[1].peak)
  })

  it('is followed from the end of the release unless told, and never past its last day', () => {
    expect(firstDay(zones, 2, 70)).toBe(1)
    expect(firstDay({ ...zones, follow: 35 }, 2, 70)).toBe(34)
    expect(firstDay({ ...zones, follow: 500 }, 2, 70)).toBe(69)
    expect(edgesOf(100, { ...zones, count: 4 })).toEqual([0, 25, 50, 75, 100])
  })

  it('has beds to compare, down to one with no gaps', () => {
    const beds = bedCases(study, { ...storage, open: 0.8 })
    expect(new Set(beds.map(({ id }) => id)).size).toBe(beds.length)
    expect(beds.map(({ change }) => change.bed!.open)).toEqual([0.8, 0.8, 0.8, 0.2, 0])
  })
})

describe('water temperature', () => {
  const season = study.seasons[0]
  const daily = { ...storage, daily: true }

  it('takes each day’s own where every day has one', () => {
    const { viscosities, days } = storageOptions(study, grains, daily, season, null)
    expect(viscosities).toHaveLength(days.length)
    expect(new Set(viscosities).size).toBeGreaterThan(5)
    expect(temperatureProblem(study, season, daily)).toBeNull()
    expect(storageOptions(study, grains, storage, season, null).viscosities).toBeNull()
  })

  it('says so where a day has none, and leaves that comparison out', () => {
    const bare = { ...study, temperatures: null }
    expect(temperatureProblem(bare, season, daily)).toContain('do not cover')
    expect(temperatureCases(study, grains, storage, season).map(({ id }) => id)).toEqual([
      'daily',
      '2',
      '5',
      '10',
      '15',
      '20',
    ])
    expect(temperatureCases(bare, grains, storage, season)[0].id).toBe('2')
  })
})

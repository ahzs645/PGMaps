import { describe, expect, it } from 'vitest'
import { exampleStudy } from '@/lib/goldflow/study'
import { grainDefaults, readSettings, settingsText, storageDefaults } from './settings'

const study = exampleStudy()
const [grains, storage] = [grainDefaults(study), storageDefaults(study)]

describe('saved settings', () => {
  it('read back as they were saved', () => {
    const changed = { ...grains, count: 700, deposition: !grains.deposition }
    const cracked = { ...storage, repeats: 4, cracks: { ...storage.cracks, on: true } }
    expect(readSettings(settingsText(study, changed, cracked), study)).toEqual({ grains: changed, storage: cracked })
  })

  it('keep to what the page allows, and to what this study has', () => {
    const text = settingsText(
      study,
      { ...grains, count: 1e9, minutes: 'long' as unknown as number },
      { ...storage, repeats: 900, season: 'elsewhere', stone: 'elsewhere' },
    )
    const read = readSettings(text, study)
    expect(read.grains).toMatchObject({ count: 10000, minutes: grains.minutes })
    expect(read.storage).toMatchObject({ repeats: 6, season: storage.season, stone: storage.stone })
  })

  it('refuse any other file', () => {
    expect(() => readSettings('{"a":1}', study)).toThrow(/not a settings file/)
    expect(() => readSettings('nonsense', study)).toThrow(/not a settings file/)
  })
})

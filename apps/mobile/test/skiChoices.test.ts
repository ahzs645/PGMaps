import { describe, expect, it } from 'vitest'
import { RIDE_DEFAULT_CONDITIONS } from '@/pages/dev-ski-hills/rideEngines'
import { SKI_DEFAULTS } from '@/pages/dev-ski-hills/skiDefaults'
import { hillDefaults, hillOptions, readSkiChoices, skiSettings, withHillOptions } from '../src/ski/choices'
import { EMPTY_STATE, parseAppState, serializeAppState } from '../src/storage/state'

describe('what the ski map remembers', () => {
  it('opens as the website does until something is chosen', () => {
    const { satellite, trees, avalanche } = SKI_DEFAULTS
    expect(skiSettings()).toMatchObject({ satellite, trees, avalanche, conditions: RIDE_DEFAULT_CONDITIONS })
    expect(trees).toBe(false)
    expect(hillOptions('hart')).toEqual(hillDefaults('hart'))
  })
  it('keeps only what differs, so a default changed on the website still reaches the phone', () => {
    expect(readSkiChoices(undefined)).toBeUndefined()
    expect(
      readSkiChoices({ trees: SKI_DEFAULTS.trees, names: true, conditions: RIDE_DEFAULT_CONDITIONS }),
    ).toBeUndefined()
    expect(readSkiChoices({ hills: { hart: hillDefaults('hart') } })).toBeUndefined()
    expect(readSkiChoices({ trees: true, names: false })).toEqual({ trees: true, names: false })
  })
  it('remembers each hill’s own map options, the light and the switches across a restart', () => {
    let ski = withHillOptions({ trees: true }, 'hart', { contours: false })
    ski = withHillOptions(ski, 'hart', { terrainAnalysis: 'slope' })
    const conditions = { ...RIDE_DEFAULT_CONDITIONS, weather: 'snow' as const }
    const state = parseAppState(serializeAppState({ ...EMPTY_STATE, ski: { ...ski, conditions } }))
    expect(state.ski).toEqual({
      trees: true,
      conditions,
      hills: { hart: { contours: false, terrainAnalysis: 'slope' } },
    })
    expect(hillOptions('hart', state.ski)).toMatchObject({ contours: false, terrainAnalysis: 'slope' })
    expect(hillOptions('troll', state.ski)).toEqual(hillDefaults('troll'))
    expect(parseAppState(serializeAppState(EMPTY_STATE)).ski).toBeUndefined()
  })
  it('reads anything unknown as the map as it comes', () => {
    for (const raw of [null, 'trees', [], { trees: 'yes', hills: { elsewhere: { contours: false } }, conditions: 3 }])
      expect(readSkiChoices(raw)).toBeUndefined()
  })
})

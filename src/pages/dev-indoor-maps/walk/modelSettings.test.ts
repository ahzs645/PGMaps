import { describe, expect, it } from 'vitest'
import { lightOfTime, MODEL_SETTINGS, modelLight, readModelSettings } from './modelSettings'

const today = new Date('2026-12-29T20:00:00Z')

describe('the light on the model beside a photo', () => {
  it('is the sun of the photo’s own time, in its zone or on the campus’s clock', () => {
    const noon = lightOfTime('2026-06-21T13:00:00.000-07:00')!
    expect(noon.elevationDegrees).toBeGreaterThan(55)
    expect(noon.azimuthDegrees).toBeGreaterThan(150)
    expect(noon.azimuthDegrees).toBeLessThan(200)
    const clock = lightOfTime('2026-06-21 13:00')!
    expect(clock.elevationDegrees).toBeCloseTo(noon.elevationDegrees, 1)
    // A winter evening is dark.
    expect(lightOfTime('2026-12-21T17:30:00-07:00')!.elevationDegrees).toBeLessThan(0)
    expect(lightOfTime('2024-07')).toBeUndefined()
    expect(lightOfTime(undefined)).toBeUndefined()
  })

  it('is even daylight unless another is asked for, or known', () => {
    const night = '2026-12-21T23:30:00-07:00'
    const day = modelLight(MODEL_SETTINGS, night, today)
    expect(day.elevationDegrees).toBe(46)
    expect(modelLight({ ...MODEL_SETTINGS, light: 'photo' }, night, today).elevationDegrees).toBeLessThan(-20)
    expect(modelLight({ ...MODEL_SETTINGS, light: 'photo' }, undefined, today)).toEqual(day)
    const dusk = { ...MODEL_SETTINGS.conditions, sun: { kind: 'stated', id: 'dusk' } as const }
    expect(modelLight({ ...MODEL_SETTINGS, light: 'chosen', conditions: dusk }, night, today).elevationDegrees).toBe(-3)
  })

  it('reads kept settings whatever is wrong with them', () => {
    expect(readModelSettings(null)).toEqual(MODEL_SETTINGS)
    expect(readModelSettings({ light: 'moon', conditions: 4, detailed: 'yes', theatre: 'flat' })).toEqual(
      MODEL_SETTINGS,
    )
    expect(readModelSettings({ light: 'photo', detailed: true, theatre: 'steps' })).toEqual({
      ...MODEL_SETTINGS,
      light: 'photo',
      detailed: true,
      theatre: 'steps',
    })
  })
})

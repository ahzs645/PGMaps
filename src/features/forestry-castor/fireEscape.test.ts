import { readFileSync } from 'node:fs'
import { describe, expect, it } from 'vitest'
import {
  escapeLogit,
  escapeProbability,
  TRAINING_MEAN_CLIMATE,
  vegetationCategory,
  type FireRegimeType,
  type VegetationInput,
} from './fireEscape'

const fixture = JSON.parse(
  readFileSync(new URL('../../../scripts/forestry-castor/fire-reference/fire-reference.json', import.meta.url), 'utf8'),
) as {
  vegetation: Array<VegetationInput & { vegCategory: number | null }>
  escape: Array<{
    roadDistance: number
    age: number
    vegCategory: number | null
    frt: FireRegimeType
    climate: [number, number, number]
    logit: number
    probability: number
  }>
}

describe('fireCastor ignition escape', () => {
  it('classifies vegetation as the pinned SQL CASE does in SQLite, NULLs included', () => {
    for (const { vegCategory, ...stand } of fixture.vegetation)
      expect(vegetationCategory(stand), JSON.stringify(stand)).toBe(vegCategory)
    expect(fixture.vegetation).toHaveLength(135)
  })

  it('reproduces the R expression evaluated independently from its own text', () => {
    for (const c of fixture.escape) {
      const input = {
        roadDistance: c.roadDistance,
        age: c.age,
        vegCategory: c.vegCategory,
        frt: c.frt,
        climate: { cmiMin: c.climate[0], cmi0405Diff: c.climate[1], ppt06Diff: c.climate[2] },
      }
      expect(escapeLogit(input)).toBeCloseTo(c.logit, 10)
      expect(escapeProbability(input)).toBeCloseTo(c.probability, 12)
    }
    expect(fixture.escape.length).toBeGreaterThan(100)
  })

  it('is lower near roads and higher for young vegetation, other terms at the training means', () => {
    const at = (roadDistance: number, vegCategory: number, age: number) =>
      escapeProbability({ roadDistance, age, vegCategory, frt: 12, climate: TRAINING_MEAN_CLIMATE })
    // Hand check at the means: logit = -0.68527 + 0.53639 * z(road) - 0.85132 (FRT 12), conifer, age 120.166.
    const z = (Math.log(1001) - 5.097055) / 2.597461
    expect(at(1000, 1, 120.166)).toBeCloseTo(1 / (1 + Math.exp(-(-0.68527 + 0.53639 * z - 0.85132))), 12)
    expect(at(50, 1, 120)).toBeLessThan(at(5000, 1, 120))
    expect(at(1000, 4, 5)).toBeGreaterThan(at(1000, 1, 5))
    expect(at(1000, 6, 5)).toBe(0)
  })
})

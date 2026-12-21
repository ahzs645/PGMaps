import { describe, expect, it } from 'vitest'
import { SCORE_METRICS, SCORE_PRESETS, ZERO_WEIGHTS } from '../constants'
import { groupEquationTerms } from './equationGroups'

const preset = (key: string) => SCORE_PRESETS.find((entry) => entry.key === key)!
const read = (groups: ReturnType<typeof groupEquationTerms>) =>
  Object.fromEntries(groups.map((group) => [group.key, group.terms.map((term) => term.metric.key)]))

describe('groupEquationTerms', () => {
  it('reads both equity presets as gaps: less service, more need', () => {
    const park = groupEquationTerms(SCORE_METRICS, preset('parkAccessEquity').weights, 'additive')
    expect(read(park).higher.sort()).toEqual(['cimdComposite', 'populationDensity'])
    expect(read(park).lower.sort()).toEqual([
      'amenityDensity',
      'parkAreaRatio',
      'parkTransit20Access',
      'parkWalk10Access',
      'parkWalk20Access',
    ])
    expect(park.map((group) => Math.round(group.share! * 100))).toEqual([24, 76])

    const transit = groupEquationTerms(SCORE_METRICS, preset('transitEquity').weights, 'additive')
    expect(read(transit).higher.sort()).toEqual(['cimdEconomicDependency', 'populationDensity'])
    expect(read(transit).lower).toHaveLength(5)
  })

  it('gives shares of the weight that counts, whatever the total', () => {
    const [higher, lower] = groupEquationTerms(
      SCORE_METRICS,
      { ...ZERO_WEIGHTS, parkAreaRatio: 30, populationDensity: -10 },
      'additive',
    )
    expect(higher.terms[0].share).toBeCloseTo(0.75)
    expect(lower.terms[0].share).toBeCloseTo(0.25)
  })

  it('follows the method where it ignores the sign or the weight', () => {
    const weights = { ...ZERO_WEIGHTS, parkWalk10Access: -20, populationDensity: 10 }
    const groups = groupEquationTerms(SCORE_METRICS, weights, 'accessThreshold')
    expect(read(groups)).toEqual({ higher: ['parkWalk10Access'], unused: ['populationDensity'] })
    expect(groups.every((group) => group.share === null)).toBe(true)
  })

  it('is empty for an empty equation', () => {
    expect(groupEquationTerms(SCORE_METRICS, ZERO_WEIGHTS, 'additive')).toEqual([])
  })
})

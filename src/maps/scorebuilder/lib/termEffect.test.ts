import { describe, expect, it } from 'vitest'

import { SCORE_METRICS } from '../constants'
import { BC_ENVIRO_SCREEN_METRICS } from '../constants/bcEnviroScreenMetrics'
import { equationTermEffect } from './termEffect'

const metric = (key: string) => {
  const found = [...SCORE_METRICS, ...BC_ENVIRO_SCREEN_METRICS].find((candidate) => candidate.key === key)
  if (!found) throw new Error(`No metric ${key}`)
  return found
}

describe('equationTermEffect', () => {
  it('reads the sign and weight in the weighted average and geometric mean', () => {
    for (const method of ['additive', 'geometric'] as const) {
      // Population density is "lower helps" by default, but a + weight raises the score.
      expect(equationTermEffect(method, metric('populationDensity'), 20)).toMatchObject({
        counted: true,
        usesSign: true,
        usesWeight: true,
        raises: 1,
        summary: 'higher raises the score',
      })
      expect(equationTermEffect(method, metric('foodRiskScore'), -25).raises).toBe(-1)
    }
  })

  it('takes the direction from the metric under cumulative burden', () => {
    const positive = equationTermEffect('cumulativeBurden', metric('populationDensity'), 20)
    const negative = equationTermEffect('cumulativeBurden', metric('populationDensity'), -20)
    expect(positive).toMatchObject({ counted: true, usesSign: false, usesWeight: true })
    expect(negative.raises).toBe(positive.raises)
    expect(positive.signReason).toBeTruthy()
    expect(equationTermEffect('cumulativeBurden', metric('monitorCount'), 10).counted).toBe(false)
  })

  it('ignores sign and weight under the access threshold, and leaves non-access metrics out', () => {
    expect(equationTermEffect('accessThreshold', metric('parkWalk10Access'), 10)).toMatchObject({
      counted: true,
      usesSign: false,
      usesWeight: false,
    })
    expect(equationTermEffect('accessThreshold', metric('restaurantDensity'), 40).counted).toBe(false)
  })

  it('leaves negative and non-indicator terms out of BC EnviroScreen', () => {
    const indicator = BC_ENVIRO_SCREEN_METRICS[0]
    expect(equationTermEffect('bcEnviroScreenProduct', indicator, 10)).toMatchObject({
      counted: true,
      usesWeight: true,
    })
    expect(equationTermEffect('bcEnviroScreenProduct', indicator, -10).counted).toBe(false)
    expect(equationTermEffect('bcEnviroScreenProduct', metric('restaurantDensity'), 10).counted).toBe(false)
  })
})

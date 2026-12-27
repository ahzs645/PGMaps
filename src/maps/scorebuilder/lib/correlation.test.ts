import { describe, expect, it } from 'vitest'
import { openingViews } from '@/lib/mapApps/defaults'
import { bothPerLandArea, describeAssociation, residualColorScale, strongestPairs } from './correlation'
import { getResidualColor, RESIDUAL_POSITIVE_COLOR } from './correlationColors'
import { SCORE_METRICS } from '../constants'
import type { RegionMetricRow } from './scoring'
import { seededRandom } from './spatialAutocorrelation'

describe('residualColorScale', () => {
  it('ignores the outliers that would wash out every other region', () => {
    const residuals = [...Array.from({ length: 28 }, (_, index) => (index % 2 ? 1 : -1)), 500, -400, 300]
    const scale = residualColorScale(residuals)
    expect(scale).toBe(1)
    expect(getResidualColor(1, scale)).toBe(RESIDUAL_POSITIVE_COLOR)
  })

  it('falls back to the largest residual when most sit exactly on the line', () => {
    expect(residualColorScale([0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 7])).toBe(7)
  })

  it('handles no residuals', () => {
    expect(residualColorScale([])).toBe(0)
  })
})

describe('describeAssociation', () => {
  it('does not call a strong rank relationship weak', () => {
    const { strength, note } = describeAssociation(0.25, 0.7)
    expect(strength).toBe('Very strong')
    expect(note).toMatch(/Spearman/)
  })

  it('flags a Pearson r lifted by a few extreme regions', () => {
    expect(describeAssociation(0.8, 0.3).note).toMatch(/extreme regions/)
  })

  it('stays quiet when the two agree', () => {
    expect(describeAssociation(0.5, 0.56)).toEqual({ strength: 'Strong', note: null })
  })

  it('reads the size of a negative relationship', () => {
    expect(describeAssociation(-0.4, -0.45).strength).toBe('Moderate')
  })
})

describe('strongestPairs', () => {
  const metric = (key: string) => SCORE_METRICS.find((entry) => entry.key === key)!
  const rowsOf = (count: number, metrics: (index: number) => Record<string, number>) =>
    Array.from({ length: count }, (_, index) => ({ metrics: metrics(index) })) as unknown as RegionMetricRow[]
  const names = (rows: RegionMetricRow[]) =>
    strongestPairs(rows).pairs.map((pair) => [pair.metricX, pair.metricY].sort().join('|'))

  it('skips pairs from one topic, which are usually views of the same data', () => {
    const rows = rowsOf(12, (index) => ({
      avgAssessedValue: index,
      buildingAge: index * 2,
      treeDensity: index * index,
    }))
    expect(metric('avgAssessedValue').category).toBe(metric('buildingAge').category)
    expect(names(rows)).toEqual(['avgAssessedValue|treeDensity', 'buildingAge|treeDensity'])
  })

  it('skips two metrics per square kilometre, which share a divisor', () => {
    const rows = rowsOf(12, (index) => ({ crimeDensity: index, treeDensity: index }))
    expect(strongestPairs(rows)).toEqual({ pairs: [], compared: 0 })
    expect(bothPerLandArea('crimeDensity', 'treeDensity')).toBe(true)
    expect(bothPerLandArea('crimeDensity', 'avgAssessedValue')).toBe(false)
  })

  it('skips a composite and what it is worked out from', () => {
    const rows = rowsOf(12, (index) => ({ shadeGap: index, cimdComposite: index }))
    expect(strongestPairs(rows).compared).toBe(0)
  })

  it('lists nothing for unrelated metrics, however many it compares', () => {
    let listed = 0
    for (let seed = 1; seed <= 20; seed += 1) {
      const random = seededRandom(seed)
      const rows = rowsOf(31, () => Object.fromEntries(SCORE_METRICS.slice(0, 40).map(({ key }) => [key, random()])))
      const { pairs, compared } = strongestPairs(rows)
      expect(compared).toBeGreaterThan(200)
      if (pairs.length) listed += 1
    }
    // One study area in twenty is allowed to be fooled; without the limit all twenty were.
    expect(listed).toBeLessThanOrEqual(3)
  })

  it('still lists a real relationship among many metrics', () => {
    const random = seededRandom(3)
    const rows = rowsOf(60, () => {
      const noise = Object.fromEntries(SCORE_METRICS.slice(0, 40).map(({ key }) => [key, random()]))
      return { ...noise, avgAssessedValue: noise.parkAreaRatio + 0.3 * random() }
    })
    expect(names(rows)).toContain('avgAssessedValue|parkAreaRatio')
  })
})

it('opens on two metrics that are not both divided by land area', () => {
  expect(bothPerLandArea(openingViews.labs.x, openingViews.labs.y)).toBe(false)
})

import { readFileSync } from 'node:fs'
import { describe, expect, it } from 'vitest'
import {
  anomalies,
  baselineMean,
  cdVariable,
  compareWindows,
  departure,
  mannKendall,
  senSlope,
  trend,
  type YearSeries,
} from './climateDeparture'
import { betaInc, normalTwoSidedP, studentTwoSidedP } from './distributions'

/** cd's published Kootenay Lake vignette data (scripts/cd/make-cd-fixture.py). */
interface Fixture {
  regional: {
    series: Record<string, YearSeries>
    baseline: { variable: string; period: string; baseline_mean: number }[]
    trend: {
      variable: string
      period: string
      trend_start: number
      slope: number
      intercept: number
      mk_pvalue: number
      n_years: number
      anomaly_type: string
    }[]
    compare: {
      variable: string
      period: string
      mean_a: number
      mean_b: number
      difference: number
      p_value: number | null
    }[]
  }
  kotl_tmean_annual: {
    series: YearSeries
    trend: { trend_start: number; slope: number; intercept: number; mk_pvalue: number; n_years: number }[]
  }
}
const fixture = JSON.parse(
  readFileSync(new URL('./fixtures/cd-kootenay-lake.json', import.meta.url), 'utf8'),
) as Fixture
const regional = fixture.regional

describe('distributions', () => {
  it('matches known normal and t tail probabilities', () => {
    expect(normalTwoSidedP(1.959963984540054)).toBeCloseTo(0.05, 12)
    expect(normalTwoSidedP(3)).toBeCloseTo(0.0026997960632601866, 12)
    // Closed forms: one degree of freedom is Cauchy, two have p = 1 - |t| / sqrt(2 + t²).
    expect(studentTwoSidedP(2.1, 1)).toBeCloseTo(1 - (2 / Math.PI) * Math.atan(2.1), 12)
    expect(studentTwoSidedP(1.3, 2)).toBeCloseTo(1 - 1.3 / Math.sqrt(2 + 1.3 ** 2), 12)
    // Many degrees of freedom approach the normal.
    expect(studentTwoSidedP(1.96, 1e6)).toBeCloseTo(normalTwoSidedP(1.96), 5)
    expect(betaInc(2, 3, 0.4)).toBeCloseTo(0.5248, 10)
  })
})

describe('the Mann-Kendall test and Sen slope', () => {
  it('counts S and its tie-corrected variance', () => {
    const mk = mannKendall([1, 2, 2, 3])
    expect(mk.s).toBe(5)
    // n(n-1)(2n+5)/18 less one pair of ties 2·1·9/18
    expect(mk.varS).toBeCloseTo((4 * 3 * 13 - 2 * 1 * 9) / 18, 12)
  })

  it('takes the median pairwise slope and median intercept', () => {
    // Pair slopes 2, 0.5, 4/3, -1, 1, 3: median (1 + 4/3) / 2; intercepts' median then 1/12.
    const { slope, intercept } = senSlope([1, 2, 3, 4], [1, 3, 2, 5])
    expect(slope).toBeCloseTo(7 / 6, 12)
    expect(intercept).toBeCloseTo(1 / 12, 12)
  })
})

describe("cd's Kootenay Lake vignette, reproduced", () => {
  it('reproduces the README: Kootenay Lake group, annual mean temperature, 1951–1980 baseline', () => {
    const d = departure(fixture.kotl_tmean_annual.series, cdVariable('tmean')!)
    const from1951 = d.trends.find((t) => t.trendStart === 1951)!
    // README: slope 0.025 °C a year over 75 years, total change 1.9 °C, p 0.
    expect(from1951.nYears).toBe(75)
    expect(Number(from1951.slope.toFixed(3))).toBe(0.025)
    expect(Number(from1951.totalChange.toFixed(1))).toBe(1.9)
    expect(from1951.pValue).toBe(0)
    for (const published of fixture.kotl_tmean_annual.trend) {
      const t = d.trends.find((x) => x.trendStart === published.trend_start)!
      expect([t.slope, t.intercept, t.pValue, t.nYears]).toEqual([
        published.slope,
        published.intercept,
        published.mk_pvalue,
        published.n_years,
      ])
    }
  })

  it.each(regional.baseline.map((b) => [`${b.variable}/${b.period}`, b] as const))('baseline mean of %s', (key, b) => {
    expect(baselineMean(regional.series[key], [1951, 1980])).toBeCloseTo(b.baseline_mean, 9)
  })

  it.each(regional.trend.map((t) => [`${t.variable}/${t.period} from ${t.trend_start}`, t] as const))(
    'trend of %s on its anomalies',
    (_, t) => {
      const series = regional.series[`${t.variable}/${t.period}`]
      const variable = cdVariable(t.variable)!
      expect(variable.anomalyType).toBe(t.anomaly_type)
      const ano = anomalies(series, baselineMean(series, [1951, 1980]), variable.anomalyType)
      const ours = trend(ano, t.trend_start)!
      expect(ours.nYears).toBe(t.n_years)
      expect(ours.slope).toBe(t.slope)
      expect(ours.intercept).toBe(t.intercept)
      expect(ours.pValue).toBe(t.mk_pvalue)
    },
  )

  it.each(regional.compare.map((c) => [`${c.variable}/${c.period}`, c] as const))(
    '2015–2025 against 1951–1980 for %s',
    (key, c) => {
      const ours = compareWindows(regional.series[key])
      expect(ours.meanA).toBeCloseTo(c.mean_a, 9)
      expect(ours.meanB).toBeCloseTo(c.mean_b, 9)
      expect(ours.difference).toBeCloseTo(c.difference, 9)
      expect(ours.pValue).toBe(c.p_value)
    },
  )

  it('caps a percent of normal at ±200 and leaves missing years empty', () => {
    const s: YearSeries = { years: [2000, 2001, 2002], values: [0, 10, null] }
    expect(anomalies(s, 2, 'pct_normal').values).toEqual([-100, 200, null])
    expect(anomalies(s, 2, 'absolute').values).toEqual([-2, 8, null])
    expect(trend(s, 2000)).toBeNull()
  })
})

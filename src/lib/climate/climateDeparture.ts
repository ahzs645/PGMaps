/**
 * How far an area's climate has moved from a chosen baseline: a TypeScript port of the statistics in
 * New Graph Environment's R package cd (https://github.com/NewGraphEnvironment/cd, MIT, © 2026 New Graph
 * Environment Ltd.; `R/cd_baseline.R`, `cd_anomaly.R`, `cd_trend.R`, `cd_compare.R`, `cd_variables.R`
 * at the commit reviewed on 20 December 2026; see `NOTICE-CD.md`). cd's trends call R's Kendall
 * (`MannKendall`) and zyp (`zyp.sen`) packages and its comparison `stats::t.test`; those are written here
 * from their published definitions (Mann 1945, Kendall 1975, Sen 1968, Welch 1947), not from their code,
 * and checked against cd's own published vignette tables (`climateDeparture.test.ts`).
 * Pure: no DOM or network access.
 */
import { normalTwoSidedP, studentTwoSidedP } from './distributions'

export type AnomalyType = 'absolute' | 'pct_normal' | 'pct_point_diff'

export interface ClimateVariable {
  variable: string
  longName: string
  unit: string
  anomalyType: AnomalyType
  /** Whether a percent change of the raw values means anything (a real zero, not already a percent). */
  pctChange: boolean
}

/** cd's variable registry (`cd_variables()`): units are the anomaly's. */
export const CD_VARIABLES: readonly ClimateVariable[] = [
  ['tmean', 'Mean temperature', '°C', 'absolute', false],
  ['tmax', 'Maximum temperature', '°C', 'absolute', false],
  ['tmin', 'Minimum temperature', '°C', 'absolute', false],
  ['prcp', 'Precipitation', '%', 'pct_normal', true],
  ['vpd', 'Vapour pressure deficit', 'hPa', 'absolute', true],
  ['rh', 'Relative humidity', '%', 'absolute', false],
  ['soil_moisture', 'Soil moisture', '%', 'pct_normal', true],
  ['swe', 'Snow water equivalent', '%', 'pct_normal', true],
  ['snowfall', 'Snowfall', '%', 'pct_normal', true],
  ['snowmelt', 'Snowmelt', '%', 'pct_normal', true],
  ['snow_cover', 'Snow cover', '%', 'pct_point_diff', false],
  ['swe_max', 'Annual peak snow water equivalent', '%', 'pct_normal', true],
  ['snowfall_fraction', 'Snowfall fraction', '%', 'pct_point_diff', false],
  ['snowmelt_doy_50', 'Day of 50% melt', 'day', 'absolute', false],
  ['snowmelt_rate_peak', 'Peak weekly melt rate', 'mm/wk', 'absolute', true],
].map(([variable, longName, unit, anomalyType, pctChange]) => ({
  variable: variable as string,
  longName: longName as string,
  unit: unit as string,
  anomalyType: anomalyType as AnomalyType,
  pctChange: pctChange as boolean,
}))

export const cdVariable = (name: string) => CD_VARIABLES.find((v) => v.variable === name)

/** One value per year (`cd_extract()`'s area mean); null where the year has none. */
export interface YearSeries {
  years: number[]
  values: (number | null)[]
}

const round = (v: number, digits = 4) => {
  const f = 10 ** digits
  return Math.round(v * f) / f
}
const finite = (v: number | null | undefined): v is number => typeof v === 'number' && Number.isFinite(v)
const mean = (xs: number[]) => xs.reduce((a, b) => a + b, 0) / xs.length

function median(xs: number[]): number {
  const s = [...xs].sort((a, b) => a - b)
  const m = s.length >> 1
  return s.length % 2 ? s[m] : (s[m - 1] + s[m]) / 2
}

/** The mean over the baseline years (`cd_baseline()`); NaN when none of them has a value. */
export function baselineMean(series: YearSeries, baselineYears: [number, number]): number {
  const [from, to] = baselineYears
  const values = series.values.filter(
    (v, i): v is number => finite(v) && series.years[i] >= from && series.years[i] <= to,
  )
  return values.length ? mean(values) : NaN
}

/**
 * Each year's departure from the baseline mean (`cd_anomaly()`): a difference for `absolute` and
 * `pct_point_diff`, a percent of normal less 100, held within ±`capPct`, for `pct_normal`.
 */
export function anomalies(series: YearSeries, baseline: number, type: AnomalyType, capPct = 200): YearSeries {
  return {
    years: series.years,
    values: series.values.map((v) => {
      if (!finite(v)) return null
      if (type !== 'pct_normal') return v - baseline
      return Math.min(Math.max((v / baseline) * 100 - 100, -capPct), capPct)
    }),
  }
}

export interface MannKendall {
  s: number
  varS: number
  tau: number
  /** Two-sided p-value: the normal approximation with continuity correction and the variance corrected for ties. */
  p: number
}

/** The Mann-Kendall trend test of a series in time order. */
export function mannKendall(values: number[]): MannKendall {
  const n = values.length
  let s = 0
  for (let i = 0; i < n - 1; i++) for (let j = i + 1; j < n; j++) s += Math.sign(values[j] - values[i])
  const counts = new Map<number, number>()
  for (const v of values) counts.set(v, (counts.get(v) ?? 0) + 1)
  let ties = 0,
    tiedPairs = 0
  for (const t of counts.values())
    if (t > 1) {
      ties += t * (t - 1) * (2 * t + 5)
      tiedPairs += (t * (t - 1)) / 2
    }
  const varS = (n * (n - 1) * (2 * n + 5) - ties) / 18
  const pairs = (n * (n - 1)) / 2
  const tau = s / Math.sqrt(pairs * (pairs - tiedPairs))
  const z = s === 0 || varS <= 0 ? 0 : (s - Math.sign(s)) / Math.sqrt(varS)
  return { s, varS, tau, p: varS > 0 ? normalTwoSidedP(z) : 1 }
}

/** Sen's slope (the median of every pair's slope) and the median intercept, as `zyp.sen` reports them. */
export function senSlope(x: number[], y: number[]): { slope: number; intercept: number } {
  const slopes: number[] = []
  for (let i = 0; i < x.length - 1; i++)
    for (let j = i + 1; j < x.length; j++) {
      const m = (y[i] - y[j]) / (x[i] - x[j])
      if (Number.isFinite(m)) slopes.push(m)
    }
  const slope = median(slopes)
  return { slope, intercept: median(y.map((v, i) => v - slope * x[i])) }
}

export interface Trend {
  trendStart: number
  /** Per year, in the series' unit, to 4 places as cd prints it. */
  slope: number
  intercept: number
  pValue: number
  nYears: number
  /** Slope × years, cd_summary()'s "Total Change". */
  totalChange: number
}

/** `cd_trend()` for one series and start year; null when fewer than 3 years have values. */
export function trend(series: YearSeries, trendStart: number): Trend | null {
  const x: number[] = [],
    y: number[] = []
  series.years.forEach((year, i) => {
    const v = series.values[i]
    if (year >= trendStart && finite(v)) {
      x.push(year)
      y.push(v)
    }
  })
  if (x.length < 3) return null
  const sen = senSlope(x, y)
  const slope = round(sen.slope)
  return {
    trendStart,
    slope,
    intercept: round(sen.intercept),
    pValue: round(mannKendall(y).p),
    nYears: x.length,
    totalChange: slope * x.length,
  }
}

export interface WindowComparison {
  meanA: number
  meanB: number
  difference: number
  /** Welch's two-sample t-test, two-sided; null with fewer than 8 years in either window (cd's rule). */
  pValue: number | null
}

/** `cd_compare(method = "mean_diff", test = "t")`: a recent window's mean against an earlier one's. */
export function compareWindows(
  series: YearSeries,
  windowA: [number, number] = [2015, 2025],
  windowB: [number, number] = [1951, 1980],
): WindowComparison {
  const pick = ([from, to]: [number, number]) =>
    series.values.filter((v, i): v is number => finite(v) && series.years[i] >= from && series.years[i] <= to)
  const a = pick(windowA),
    b = pick(windowB)
  const meanA = mean(a),
    meanB = mean(b)
  return { meanA, meanB, difference: meanA - meanB, pValue: a.length < 8 || b.length < 8 ? null : round(welchP(a, b)) }
}

function welchP(a: number[], b: number[]): number {
  const variance = (xs: number[], m: number) => xs.reduce((s, v) => s + (v - m) ** 2, 0) / (xs.length - 1)
  const ma = mean(a),
    mb = mean(b)
  const va = variance(a, ma) / a.length,
    vb = variance(b, mb) / b.length
  const se = Math.sqrt(va + vb)
  if (se === 0) return NaN
  const t = (ma - mb) / se
  const df = (va + vb) ** 2 / (va ** 2 / (a.length - 1) + vb ** 2 / (b.length - 1))
  return studentTwoSidedP(t, df)
}

export interface Departure {
  variable: ClimateVariable
  baselineYears: [number, number]
  baselineMean: number
  anomalies: YearSeries
  trends: Trend[]
  comparison: WindowComparison
}

/** cd's whole chain for one variable and period: baseline, anomalies, trends on the anomalies, and the window comparison. */
export function departure(
  series: YearSeries,
  variable: ClimateVariable,
  baselineYears: [number, number] = [1951, 1980],
  trendStarts: number[] = [1951, 1981],
): Departure {
  const base = baselineMean(series, baselineYears)
  const ano = anomalies(series, base, variable.anomalyType)
  return {
    variable,
    baselineYears,
    baselineMean: base,
    anomalies: ano,
    trends: trendStarts.flatMap((start) => trend(ano, start) ?? []),
    comparison: compareWindows(series, [2015, 2025], baselineYears),
  }
}

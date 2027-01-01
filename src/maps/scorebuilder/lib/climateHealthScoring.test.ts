import { describe, expect, it } from 'vitest'
import { CLIMATE_HEALTH_EXAMPLES } from '../constants/climateHealthExamples'
import { CLIMATE_HEALTH_METRICS, CLIMATE_HEALTH_METRIC_PREFIX } from '../constants/climateHealthMetrics'
import { SCORE_BUILDER_EXAMPLES } from '../constants/examples'
import { SCORE_METRICS } from '../constants/metrics'
import { limitToClimateHealthRegion } from '../hooks/useScoreBuilderDatasets'
import { inClimateHealthRegion, parseClimateHealthDocument } from '../hooks/useClimateHealthData'
import type { RegionDataCounts, ScoreBuilderRegion, ScoreMethodSettings, ScoreMetricWeightMap } from '../types'
import { climateHealthIndexScores, type RegionMetricRow } from './scoring'
import { parseAggregationMethod, parseClimateHealthCategoryWeight, parseClimateHealthRegion } from './urlState'
import { equationTermEffect } from './termEffect'

const key = (indicator: string) => `${CLIMATE_HEALTH_METRIC_PREFIX}${indicator}`

function row(id: string, values: Record<string, number>, joined = true): RegionMetricRow {
  return {
    region: { id, code: id, name: id, source: 'census', level: 'bcDaSimplified' } as ScoreBuilderRegion,
    metrics: Object.fromEntries(
      Object.entries(values).map(([indicator, value]) => [key(indicator), value]),
    ) as RegionMetricRow['metrics'],
    counts: { climateHealthJoinedCount: joined ? 1 : 0 } as RegionDataCounts,
  }
}

const settings = (
  categoryWeights: ScoreMethodSettings['climateHealth']['categoryWeights'],
): ScoreMethodSettings['climateHealth'] => ({ region: 'vchFh', categoryWeights })

const weights = (entries: Record<string, number>) =>
  Object.fromEntries(
    Object.entries(entries).map(([indicator, weight]) => [key(indicator), weight]),
  ) as ScoreMetricWeightMap

describe('climateHealthIndexScores', () => {
  const rows = [
    row('a', { tmaxMean: 0.9, under5: 0.1, noCert: 0.5 }),
    row('b', { tmaxMean: 0.5, under5: 0.5, noCert: 0.5 }),
    row('c', { tmaxMean: 0.1, under5: 0.9, noCert: 0.5 }),
    row('d', { tmaxMean: 0.3, under5: 0.3, noCert: 0.5 }),
  ]
  const values = (entry: RegionMetricRow) => entry.metrics

  it('ranks by the weighted sum of standardized category scores, as percentiles', () => {
    const exposureOnly = climateHealthIndexScores(
      rows,
      values,
      weights({ tmaxMean: 100, under5: 100 }),
      settings({ exposure: 1, sensitivity: 0, adaptiveCapacity: 0 }),
    )
    expect(rows.map((entry) => exposureOnly.get(entry))).toEqual([0.875, 0.625, 0.125, 0.375])

    const sensitivityOnly = climateHealthIndexScores(
      rows,
      values,
      weights({ tmaxMean: 100, under5: 100 }),
      settings({ exposure: 0, sensitivity: 5, adaptiveCapacity: 0 }),
    )
    expect(rows.map((entry) => sensitivityOnly.get(entry))).toEqual([0.125, 0.625, 0.875, 0.375])
  })

  it('weights the categories, not the raw indicator spreads', () => {
    // Exposure spreads 0.1-0.9, sensitivity only 0.49-0.51, but standardized they count alike.
    const narrow = [
      row('a', { tmaxMean: 0.9, under5: 0.49 }),
      row('b', { tmaxMean: 0.1, under5: 0.51 }),
      row('c', { tmaxMean: 0.5, under5: 0.5 }),
    ]
    const scores = climateHealthIndexScores(
      narrow,
      values,
      weights({ tmaxMean: 1, under5: 1 }),
      settings({ exposure: 1, sensitivity: 1, adaptiveCapacity: 1 }),
    )
    expect(scores.get(narrow[0])).toBeCloseTo(scores.get(narrow[1])!, 10)
  })

  it('leaves out categories with no weighted indicator and constant categories', () => {
    const scores = climateHealthIndexScores(
      rows,
      values,
      weights({ tmaxMean: 100, noCert: 100 }),
      settings({ exposure: 1, sensitivity: 1, adaptiveCapacity: 1 }),
    )
    expect(rows.map((entry) => scores.get(entry))).toEqual([0.875, 0.625, 0.125, 0.375])
  })

  it('reads a negative weight the other way', () => {
    const scores = climateHealthIndexScores(
      rows,
      values,
      weights({ tmaxMean: -100 }),
      settings({ exposure: 1, sensitivity: 1, adaptiveCapacity: 1 }),
    )
    expect(rows.map((entry) => scores.get(entry))).toEqual([0.125, 0.375, 0.875, 0.625])
  })

  it('scores regions without the data 0 and keeps them out of the ranks', () => {
    const withGap = [...rows, row('e', { tmaxMean: 1 }, false)]
    const scores = climateHealthIndexScores(
      withGap,
      values,
      weights({ tmaxMean: 100 }),
      settings({ exposure: 1, sensitivity: 1, adaptiveCapacity: 1 }),
    )
    expect(scores.get(withGap[4])).toBe(0)
    expect(scores.get(withGap[0])).toBe(0.875)
  })
})

describe('climate-health release and regions', () => {
  const document = {
    schemaVersion: 1,
    das: {
      columns: ['dauid', 'ha', 'cma', 'population', 'tmaxMean', 'under5'],
      rows: [
        ['59150001', '3', '933', 500, 21.5, 4.2],
        ['59530001', '5', '970', 400, 17.1, null],
        ['59010001', '1', '997', 300, 'x', 6],
        ['', '2', '933', 1, 1, 1],
      ],
    },
  }

  it('parses the column table by DAUID and keeps gaps as null', () => {
    const rows = parseClimateHealthDocument(document)
    expect([...rows.keys()]).toEqual(['59150001', '59530001', '59010001'])
    expect(rows.get('59150001')?.values.tmaxMean).toBe(21.5)
    expect(rows.get('59530001')?.values.under5).toBeNull()
    expect(rows.get('59010001')?.values.tmaxMean).toBeNull()
    expect(rows.get('59010001')?.values.ozone2015).toBeNull()
    expect(parseClimateHealthDocument({ schemaVersion: 2, das: document.das }).size).toBe(0)
  })

  it('places DAs in the report regions', () => {
    expect(inClimateHealthRegion({ ha: '2', cma: '933' }, 'vchFh')).toBe(true)
    expect(inClimateHealthRegion({ ha: '3', cma: '933' }, 'vchFh')).toBe(true)
    expect(inClimateHealthRegion({ ha: '5', cma: '970' }, 'vchFh')).toBe(false)
    expect(inClimateHealthRegion({ ha: '5', cma: '970' }, 'princeGeorge')).toBe(true)
    expect(inClimateHealthRegion({ ha: '5', cma: '995' }, 'northern')).toBe(true)
    expect(inClimateHealthRegion({ ha: '1', cma: '997' }, 'bc')).toBe(true)
  })

  it('limits only census DA boundaries, and only once the release is in', () => {
    const rows = parseClimateHealthDocument(document)
    const regions = [
      { source: 'census', level: 'bcDaSimplified', code: '59150001' },
      { source: 'census', level: 'bcDaSimplified', code: '59530001' },
      { source: 'census', level: 'bcDaSimplified', code: '59990001' },
    ]
    expect(limitToClimateHealthRegion(regions, rows, 'vchFh').map((entry) => entry.code)).toEqual(['59150001'])
    expect(limitToClimateHealthRegion(regions, rows, 'bc')).toBe(regions)
    expect(limitToClimateHealthRegion(regions, rows, null)).toBe(regions)
    expect(limitToClimateHealthRegion(regions, new Map(), 'vchFh')).toBe(regions)
    const tracts = regions.map((entry) => ({ ...entry, level: 'ct' }))
    expect(limitToClimateHealthRegion(tracts, rows, 'vchFh')).toBe(tracts)
  })
})

describe('climate-health settings and catalogue', () => {
  it('reads the method and its settings from the URL', () => {
    expect(parseAggregationMethod('climateHealthCategories')).toBe('climateHealthCategories')
    expect(parseClimateHealthRegion('princeGeorge')).toBe('princeGeorge')
    expect(parseClimateHealthRegion('elsewhere')).toBe('vchFh')
    expect(parseClimateHealthCategoryWeight('60.9')).toBe(60.9)
    expect(parseClimateHealthCategoryWeight(null)).toBe(1)
    expect(parseClimateHealthCategoryWeight('500')).toBe(100)
    expect(parseClimateHealthCategoryWeight('-2')).toBe(0)
  })

  it('appends the indicators after every earlier metric, so old weight URLs keep their positions', () => {
    const keys = SCORE_METRICS.map((metric) => metric.key)
    const start = keys.indexOf(CLIMATE_HEALTH_METRICS[0].key)
    expect(keys.slice(start, start + CLIMATE_HEALTH_METRICS.length)).toEqual(
      CLIMATE_HEALTH_METRICS.map((metric) => metric.key),
    )
    // Only sources added since may follow them.
    expect(
      keys.slice(start + CLIMATE_HEALTH_METRICS.length).every((key) => /^(publishedIndex|areaMeasure)\./.test(key)),
    ).toBe(true)
  })

  it('offers each hazard for both study areas, weighting only climate-health indicators', () => {
    expect(CLIMATE_HEALTH_EXAMPLES).toHaveLength(8)
    const listed = new Set(SCORE_BUILDER_EXAMPLES.map((example) => example.key))
    const known = new Set(CLIMATE_HEALTH_METRICS.map((metric) => metric.key))
    for (const example of CLIMATE_HEALTH_EXAMPLES) {
      expect(listed.has(example.key)).toBe(true)
      const weighted = Object.entries(example.weights).filter(([, weight]) => weight !== 0)
      expect(weighted.length).toBeGreaterThan(5)
      expect(weighted.every(([metricKey]) => known.has(metricKey))).toBe(true)
      expect(example.methodSettings?.aggregation).toBe('climateHealthCategories')
    }
  })

  it('explains what a term does under the method', () => {
    const heat = CLIMATE_HEALTH_METRICS.find((metric) => metric.key === key('tmaxMean'))!
    expect(equationTermEffect('climateHealthCategories', heat, 40)).toMatchObject({ counted: true, raises: 1 })
    expect(equationTermEffect('climateHealthCategories', heat, -40)).toMatchObject({ counted: true, raises: -1 })
    const other = SCORE_METRICS.find((metric) => metric.key === 'parkDensity')!
    expect(equationTermEffect('climateHealthCategories', other, 40).counted).toBe(false)
  })
})

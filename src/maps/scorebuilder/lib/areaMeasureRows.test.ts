import { readFileSync } from 'node:fs'
import { describe, expect, it } from 'vitest'
import { areaMeasureMetricKey } from '@/lib/areaMeasures/areaMeasures'
import { AREA_MEASURE_SETS } from '@/lib/areaMeasures/sets'
import {
  AREA_MEASURE_METRICS,
  SCORE_METRICS,
  ZERO_WEIGHTS,
  decodeWeightsFromParams,
  encodeWeightsToParams,
  getScoreDataSourcesForWeights,
} from '../constants'
import type { RegionDataCounts } from '../types'
import { areaMeasureMetricRows } from './areaMeasureRows'
import { metricPickerOptions } from './metricOptions'
import { formatMetricValue, metricHasCoverage } from './metrics'

const [set] = AREA_MEASURE_SETS
const payload = JSON.parse(readFileSync(`public${set.files[0]}`, 'utf8')) as unknown
const gp = areaMeasureMetricKey('cityAccess', 'gp')

describe('area measures in the labs', () => {
  it('sit after every other metric, whose places the w= links count', () => {
    expect(SCORE_METRICS.slice(-AREA_MEASURE_METRICS.length)).toEqual(AREA_MEASURE_METRICS)
  })

  it('leave a link that does not use them as long as it was', () => {
    const weights = { ...ZERO_WEIGHTS, overallDensity: 45, parkDensity: -5 }
    expect(encodeWeightsToParams(weights)).toBe('45,0,0,0,0,0,0,-5')
    expect(decodeWeightsFromParams(encodeWeightsToParams(weights))).toEqual(weights)
    expect(encodeWeightsToParams(ZERO_WEIGHTS)).toBe('0')
    const last = { ...ZERO_WEIGHTS, [SCORE_METRICS[SCORE_METRICS.length - 1].key]: 10 }
    expect(decodeWeightsFromParams(encodeWeightsToParams(last))).toEqual(last)
  })

  it('join by area code under their own keys, and count as covered one by one', () => {
    const rows = areaMeasureMetricRows([{ set, payload }], 'da')
    const row = rows.get('59530018')!
    expect(row[gp]).toBeGreaterThan(0)
    const counts = { areaMeasures: { ...row, [gp]: null } } as unknown as RegionDataCounts
    expect(metricHasCoverage(areaMeasureMetricKey('cityAccess', 'care'), counts)).toBe(true)
    expect(metricHasCoverage(gp, counts)).toBe(false)
    expect(metricHasCoverage(gp, {} as RegionDataCounts)).toBe(false)
  })

  it('are offered only at the levels they were worked out for, and say so elsewhere', () => {
    const option = (level: 'da' | 'db' | 'ct') =>
      metricPickerOptions('census', level).find((entry) => entry.value === gp)
    expect(option('da')?.disabled).toBe(false)
    expect(option('db')?.disabled).toBe(false)
    expect(option('ct')).toMatchObject({ disabled: true, title: set.requirement })
  })

  it('switch their source on, and read as minutes with the longest marked', () => {
    expect(getScoreDataSourcesForWeights({ ...ZERO_WEIGHTS, [gp]: 10 })).toEqual(['areaMeasure'])
    expect(formatMetricValue(gp, 23.6, true)).toBe('24 min')
    expect(formatMetricValue(gp, 90, true)).toBe('90+ min')
  })
})

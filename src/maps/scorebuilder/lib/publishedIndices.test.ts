import { describe, expect, it } from 'vitest'
import { AREA_MEASURE_METRICS, PUBLISHED_INDEX_METRICS, SCORE_METRICS } from '../constants'
import { publishedIndexReleaseFor } from '../constants/publishedIndexMetrics'
import { isMetricAvailableOnBoundary } from './metrics'
import { metricPickerOptions } from './metricOptions'
import { parsePublishedIndexRelease } from './publishedIndices'

describe('published indices', () => {
  it('sit after every earlier metric, whose places the w= links count', () => {
    // Only the area measures, added since, may follow them.
    const last = SCORE_METRICS.slice(0, -AREA_MEASURE_METRICS.length)
    expect(last.slice(-PUBLISHED_INDEX_METRICS.length)).toEqual(PUBLISHED_INDEX_METRICS)
  })

  it('load only on the geography they were published for', () => {
    expect(publishedIndexReleaseFor('postal', 'fsa')).toBe('mhccaCvi')
    expect(publishedIndexReleaseFor('regionalDistrict', 'regionalDistrict')).toBe('laep')
    expect(publishedIndexReleaseFor('census', 'da')).toBeNull()
    const cvi = PUBLISHED_INDEX_METRICS.find((metric) => metric.key === 'publishedIndex.cviObserved')!
    expect(isMetricAvailableOnBoundary(cvi, 'postal', 'fsa')).toBe(true)
    expect(isMetricAvailableOnBoundary(cvi, 'census', 'da')).toBe(false)
    const option = metricPickerOptions('census', 'da').find((entry) => entry.value === cvi.key)
    expect(option).toMatchObject({ disabled: true, title: cvi.boundaryRequirementLabel })
  })

  it('reads the climate vulnerability scores as published, and a missing one as missing', () => {
    const rows = parsePublishedIndexRelease('mhccaCvi', {
      schemaVersion: 2,
      rows: [
        { fsa: 'V2N', scores: { observedCvi: 8.178, projectedCvi: null } },
        { fsa: 'V3V', scores: { observedCvi: -6.84, projectedCvi: -5 } },
        { name: 'no code' },
      ],
    })
    expect([...rows.keys()]).toEqual(['V2N', 'V3V'])
    expect(rows.get('V2N')).toEqual({ 'publishedIndex.cviObserved': 8.178, 'publishedIndex.cviProjected': null })
    expect(rows.get('V3V')?.['publishedIndex.cviObserved']).toBe(-6.84)
    expect(parsePublishedIndexRelease('mhccaCvi', { schemaVersion: 3, rows: [{ fsa: 'V2N' }] }).size).toBe(0)
  })

  it('joins the economic profiles by regional district, leaving out what was withheld', () => {
    const rows = parsePublishedIndexRelease('laep', {
      records: [
        {
          id: '5953',
          vulnerability_2020: 67.4,
          vulnerability_2020_status: 'reported',
          diversity_2020: 66.9,
          diversity_2020_status: 'reported',
          forestry_dependency_2020: 12.4,
          forestry_dependency_2020_status: 'suppressed',
        },
        { id: '5959', vulnerability_2020: 50, vulnerability_2020_status: 'reported' },
      ],
    })
    expect(Object.fromEntries(rows)).toEqual({
      RDFFG: {
        'publishedIndex.forestVulnerability': 67.4,
        'publishedIndex.forestDependency': null,
        'publishedIndex.economicDiversity': 66.9,
      },
    })
    expect(parsePublishedIndexRelease('laep', null).size).toBe(0)
  })
})

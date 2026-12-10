import { describe, expect, it } from 'vitest'
import { area, toAlbers } from '@/lib/geo/albersOverlay'
import { ZONING_9446 } from './publishedBoundaries'
import {
  amendmentLink,
  constructionTiming,
  historicalNonconformingUse,
  latestZoningAmendment,
  mappedAmendmentPids,
  parcelAmendments,
  ZONING_AMENDMENTS,
} from './zoningHistory'

describe('published zoning amendment history', () => {
  it('traces the current 4330 Giscome PID through both dated rezonings', () => {
    const records = parcelAmendments('009-887-288')
    expect(records.slice(0, 2)).toMatchObject([
      { basis: 'legal-description', amendment: { number: '9546', adopted: '2025-10-06' } },
      { basis: 'legal-description', amendment: { number: '9443', adopted: '2024-07-08' } },
    ])
    expect(amendmentLink(records[0].amendment).url).toMatch(/#page=5$/)
    expect(mappedAmendmentPids('2024').has('009887288')).toBe(true)
    expect(latestZoningAmendment('009-887-288')).toMatchObject({ zone: 'M2', amendment: { number: '9546' } })
  })

  it('keeps a documented historical use and its address-only location distinct from precise matches', () => {
    const record = parcelAmendments('012625612').find(({ amendment }) => amendment.number === '8993')
    expect(record?.basis).toBe('address')
    expect(historicalNonconformingUse(record!.amendment)).toContain('earlier fourplex as legal non-conforming')
    expect(mappedAmendmentPids('2019').has('012625612')).toBe(false)
    expect(mappedAmendmentPids('2019', true).has('012625612')).toBe(true)
    expect(latestZoningAmendment('012625612')).toBeNull()
    expect(ZONING_AMENDMENTS).toHaveLength(453)
  })

  it('does not infer the order of events from a same-year construction date', () => {
    expect(constructionTiming(2018, '2019-04-29')).toBe('earlier')
    expect(constructionTiming(2019, '2019-04-29')).toBe('same-year')
    expect(constructionTiming(2020, '2019-04-29')).toBe('later')
    expect(constructionTiming(null, '2019-04-29')).toBe('unknown')
  })

  it('retains the single expected zone from the linked Weisbrod Road amendment', () => {
    expect(latestZoningAmendment('011689684')).toMatchObject({ zone: 'RM2', amendment: { number: '9435' } })
  })

  it('uses the actual partial rezoning exhibit instead of the old Vista Ridge parcel description', () => {
    expect(parcelAmendments('005287391').some(({ amendment }) => amendment.number === '9446')).toBe(true)
    expect(latestZoningAmendment('005287391')).toBeNull()
    expect(mappedAmendmentPids('2025').has('005287391')).toBe(false)
    expect(ZONING_9446.features[0].properties.to).toBe('RM5')
    expect(area(toAlbers(ZONING_9446.features[0].geometry))).toBeGreaterThan(3400)
  })
})

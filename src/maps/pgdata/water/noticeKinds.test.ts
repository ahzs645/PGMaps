import { describe, expect, it } from 'vitest'
import { latestScrapedAt, mostSevereNoticeKind, noticeKindOf, withUniqueNoticeIds } from './noticeKinds'

describe('noticeKindOf', () => {
  it('reads the same kind from HealthSpace and WaterToday wording', () => {
    expect(noticeKindOf('Boil Water Notice')).toBe('boilWater')
    expect(noticeKindOf('Boil Water')).toBe('boilWater')
    expect(noticeKindOf('Boil Water Advisory')).toBe('boilWater')
    expect(noticeKindOf('Do Not Consume')).toBe('doNotConsume')
    expect(noticeKindOf('Water Quality Advisory')).toBe('qualityAdvisory')
    expect(noticeKindOf('Cyanobacteria Bloom')).toBe('cyanobacteria')
    expect(noticeKindOf('Severe Shortage')).toBe('shortage')
    expect(noticeKindOf('Spill')).toBe('spill')
    expect(noticeKindOf('Active notice')).toBe('other')
  })
})

describe('mostSevereNoticeKind', () => {
  it('takes do not consume over boil water over an advisory', () => {
    expect(mostSevereNoticeKind(['qualityAdvisory', 'boilWater'])).toBe('boilWater')
    expect(mostSevereNoticeKind(['boilWater', 'doNotConsume', 'spill'])).toBe('doNotConsume')
    expect(mostSevereNoticeKind([])).toBeNull()
  })
})

describe('withUniqueNoticeIds', () => {
  const key = (row: { url: string }) => row.url

  it('returns the same rows when every id is already its own', () => {
    const rows = [
      { id: 'a', url: 'x' },
      { id: 'b', url: 'y' },
    ]
    expect(withUniqueNoticeIds(rows, key)).toBe(rows)
  })

  it('gives notices sharing a truncated id their source address, the same on every load', () => {
    const rows = [
      { id: 'combined:healthspace-truncat', url: 'https://example.test/one' },
      { id: 'combined:healthspace-truncat', url: 'https://example.test/two' },
      { id: 'watertoday:1', url: 'https://example.test/three' },
    ]
    const ids = withUniqueNoticeIds(rows, key).map((row) => row.id)
    expect(new Set(ids).size).toBe(3)
    expect(ids).toEqual([
      'combined:healthspace-truncat|https://example.test/one',
      'combined:healthspace-truncat|https://example.test/two',
      'watertoday:1',
    ])
    expect(withUniqueNoticeIds(rows, key).map((row) => row.id)).toEqual(ids)
  })

  it('still separates repeated ids whose source address is the same or missing', () => {
    const rows = [
      { id: 'n', url: '' },
      { id: 'n', url: '' },
      { id: 'n', url: 'same' },
      { id: 'n', url: 'same' },
    ]
    expect(new Set(withUniqueNoticeIds(rows, key).map((row) => row.id)).size).toBe(4)
  })
})

describe('latestScrapedAt', () => {
  it('takes the latest readable stamp and ignores the rest', () => {
    expect(
      latestScrapedAt(['2026-05-08T18:37:49', undefined, 'not a date', '2026-05-11T01:17:01'])?.toISOString(),
    ).toBe(new Date('2026-05-11T01:17:01').toISOString())
    expect(latestScrapedAt([])).toBeNull()
  })
})

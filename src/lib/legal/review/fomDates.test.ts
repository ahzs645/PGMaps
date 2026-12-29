import { describe, expect, it } from 'vitest'
import {
  calculateFomDates,
  fomDateCheck,
  FOM_DATE_EVIDENCE_PREFIX,
  restoreFomDateEvidence,
  withFomDateSource,
} from './fomDates'
import { setFact } from './caseEdits'
import { emptyReviewCase, parseReviewCase } from './reviewCase'
import { assess } from '../../../../packages/legal-rules/engine/evaluate'
import { parsePack, releaseKey } from '../../../../packages/legal-rules/src/contract'
import permitsRaw from '../../../../packages/legal-rules/packs/bc-forest-permits.json'

describe('FOM calendar evidence', () => {
  it('uses calendar anniversaries for the FSP application window', () => {
    const start = '2024-04-17'
    const calculate = (end: string) => calculateFomDates('fom-years', { start, end })
    const before = calculate('2027-04-16')
    const after = calculate('2027-04-18')
    expect(before.status === 'ready' && before.value).toBeLessThan(3)
    expect(calculate('2027-04-17')).toMatchObject({ status: 'ready', value: 3 })
    expect(after.status === 'ready' && after.value).toBeGreaterThan(3)
  })

  it('uses the review close for BCTS, including an anniversary from leap day', () => {
    const start = '2024-02-29'
    expect(calculateFomDates('bcts-fom-after-expiry', { start, end: '2027-02-28' })).toMatchObject({
      status: 'ready',
      value: false,
    })
    expect(calculateFomDates('bcts-fom-after-expiry', { start, end: '2027-03-01' })).toMatchObject({
      status: 'ready',
      value: true,
    })
    expect(calculateFomDates('fom-years', { start, end: '2027-02-28' })).toMatchObject({
      status: 'ready',
      value: 3,
    })
  })

  it.each([
    ['3147', '2026-06-12', '2029-05-13', '2029-06-12', '2029-06-01'],
    ['3564', '2026-12-04', '2029-11-04', '2029-12-04', '2029-12-01'],
  ])('withholds an expiry answer for FOM %s when the notice and portal differ', (_, close, notice, portal, event) => {
    const dates = { start: close, end: event, portalStart: close, noticeExpiry: notice, portalExpiry: portal }
    const result = calculateFomDates('bcts-fom-after-expiry', dates)
    expect(result).toMatchObject({
      status: 'conflict',
      evidence: expect.stringContaining(`Notice expiry date ${notice}. Portal expiry date ${portal}.`),
    })
    expect(result).not.toHaveProperty('value')
    expect(calculateFomDates('bcts-fom-after-expiry', { ...dates, portalExpiry: '' }).status).toBe('conflict')
    if (result.status !== 'conflict') throw Error('Expected expiry conflict')
    const source = 'Attached notice and portal. File 1.'
    expect(restoreFomDateEvidence('bcts-fom-after-expiry', withFomDateSource(result.evidence, source))).toEqual({
      dates: { ...dates, portalEnd: '' },
      source,
    })
    expect(calculateFomDates('bcts-fom-after-expiry', { ...dates, noticeExpiry: portal })).toMatchObject({
      status: 'ready',
      value: false,
    })
  })

  it('measures calendar-day intervals across daylight saving and allows a late BCTS notice', () => {
    for (const fact of ['fom-review-days', 'bcts-fom-review-days'] as const)
      expect(calculateFomDates(fact, { start: '2025-02-15', end: '2025-03-17' })).toMatchObject({
        status: 'ready',
        value: 30,
      })
    expect(calculateFomDates('bcts-fom-notice-days', { start: '2025-04-18', end: '2025-04-17' })).toMatchObject({
      status: 'ready',
      value: -1,
    })
  })

  it('withholds missing or malformed dates and reversed review dates', () => {
    expect(calculateFomDates('fom-years', { start: '2024-04-17', end: '' }).status).toBe('missing')
    expect(calculateFomDates('fom-years', { start: '2024-02-30', end: '2025-02-28' }).status).toBe('invalid')
    expect(calculateFomDates('fom-review-days', { start: '2025-06-01', end: '2025-05-31' }).status).toBe('invalid')
    expect(fomDateCheck('toString')).toBeUndefined()
  })

  it('keeps FOM 2240’s conflicting notice and portal openings and reopens a previously answered rule', () => {
    // The notice accepts comments through May 15 and starts the operating period on May 16.
    const result = calculateFomDates('bcts-fom-review-days', {
      start: '2025-04-16',
      end: '2025-05-16',
      portalStart: '2025-04-17',
      portalEnd: '2025-05-16',
    })
    expect(result.status).toBe('conflict')
    if (result.status !== 'conflict') throw Error('Expected different opening dates')
    expect(result.evidence).toContain('2025-04-16')
    expect(result.evidence).toContain('2025-04-17')

    const pack = parsePack(permitsRaw)
    const key = releaseKey(pack)
    const date = pack.coverage.through
    let review = emptyReviewCase([key], date)
    review = setFact(review, pack, 'tenure', 'BC Timber Sales, under a timber sale licence')
    review = setFact(review, pack, 'landscape-area', 'No')
    review = setFact(review, pack, 'bcts-fom-notice', true)
    review = setFact(review, pack, 'bcts-fom-review-days', 29)
    const before = assess(date, [pack], [review.sets[key]]).releases[0].findings
    expect(before.find((f) => f.rule === 'bcts-fom-review')?.status).toBe('review_required')

    const evidence = FOM_DATE_EVIDENCE_PREFIX + result.evidence + ' Sources: attached notice and portal project 2240.'
    review = setFact(review, pack, 'bcts-fom-review-days', null, evidence)
    const reopened = parseReviewCase(JSON.parse(JSON.stringify(review)))!
    expect(reopened.sets[key].facts.find((f) => f.id === 'bcts-fom-review-days')).toMatchObject({
      value: null,
      evidence,
    })
    const after = assess(date, [pack], [reopened.sets[key]]).releases[0].findings
    expect(after.find((f) => f.rule === 'bcts-fom-review')?.status).toBe('missing_evidence')
  })
})

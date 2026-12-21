import { describe, expect, it } from 'vitest'
import type { GroundInstrumentRead, GroundRead } from '@/lib/legal/ground/groundRecord'
import { chuChuaEvidence } from './chuChua'
import { fspHistory } from './fspHistory'

const units = [{ fspId: '684', fduId: '22198', overlapHa: 1 }]
const feature = (sharePercent: number, id = '134423') => ({
  id: 'VLI polygon 277',
  name: 'Partial retention',
  overlapHa: sharePercent / 100,
  sharePercent,
  details: [],
  identifiers: [{ label: 'VLI polygon ID', value: id }],
})
const read = (features: GroundInstrumentRead['features'], status: GroundInstrumentRead['status'] = 'read') =>
  ({
    instruments: [{ instrument: 'visual-quality-objective', features, status, coveredHa: 0 }],
  }) as GroundRead

describe('Chu Chua review evidence from provincial mapped block overlap', () => {
  // Fractions independently measured in BC Albers from the actual FTEN and VLI polygons.
  it.each([
    ['HD1023', 43.9465],
    ['HD1097', 0.6727],
  ] as const)('%s keeps the measured part, not the whole block', (block, sharePercent) => {
    expect(chuChuaEvidence('A18686', block, units, read([feature(sharePercent)]))).toEqual({
      status: 'overlap',
      overlaps: [{ id: '134423', sharePercent }],
    })
  })

  it('does not infer overlap from a block name or unrelated polygon', () => {
    expect(chuChuaEvidence('A18686', 'HD1056', units, read([feature(10, '277')]))).toEqual({ status: 'no-overlap' })
    expect(chuChuaEvidence('other', 'HD1056', units, read([]))).toBeUndefined()
    expect(chuChuaEvidence('A18686', 'HD1056', [], read([]))).toEqual({ status: 'unconfirmed-unit' })
  })

  it('does not treat truncated, missing, or old polygon-number-only reads as no overlap', () => {
    expect(chuChuaEvidence('A18686', 'HD1097', units, read([], 'truncated'))).toEqual({ status: 'unread' })
    expect(chuChuaEvidence('A18686', 'HD1097', units, undefined)).toEqual({ status: 'unread' })
    expect(chuChuaEvidence('A18686', 'HD1097', units, read([{ ...feature(1), identifiers: [] }]))).toEqual({
      status: 'unread',
    })
  })
})

describe('permit-date evidence', () => {
  const am14 = {
    FSP_ID: 684,
    FSP_AMENDMENT_NUMBER: 14,
    LIFE_CYCLE_STATUS_CODE: 'APPROVED',
    PLAN_START_DATE: '2026-04-14Z',
    PLAN_DECISION_DATE: '2026-04-14Z',
    AMENDMENT_APPROVAL_DATE: '2026-04-20Z',
    PLAN_END_DATE: '2029-07-30Z',
  }

  it('keeps a current approved edition visible when the permit date lacks a supported term', () => {
    const rows = [{ ...am14, FSP_AMENDMENT_NUMBER: 10000, PLAN_START_DATE: undefined }]
    const history = fspHistory('684', rows, '2026-05-01', '2026-12-21')
    expect(history.latestApproved?.number).toBe(10000)
    expect(history.atIssue).toBeUndefined()
    expect(fspHistory('684', rows, '2026-05-01', '2026-04-19').latestApproved).toBeUndefined()
  })

  it('does not attach Amendment 14 to active CP977 or pending CP979', () => {
    expect(fspHistory('684', [am14], '2026-04-14').atIssue).toBeUndefined()
    expect(fspHistory('684', [am14], undefined).atIssue).toBeUndefined()
    expect(fspHistory('684', [am14], '2026-04-20').atIssue?.number).toBe(14)
  })

  it.each([
    ['before the term starts', { PLAN_START_DATE: '2026-04-21' }, '2026-04-20'],
    ['after the term expires', {}, '2029-07-31'],
    ['with an inverted term', { PLAN_END_DATE: '2026-04-13' }, '2026-04-20'],
    ['if approval is absent', { AMENDMENT_APPROVAL_DATE: undefined }, '2026-04-20'],
    ['if the end date is unknown', { PLAN_END_DATE: undefined }, '2026-04-20'],
    ['for draft records', { LIFE_CYCLE_STATUS_CODE: 'DRAFT' }, '2026-04-20'],
    ['for malformed dates', {}, '2026-04-31'],
  ])('leaves the mapped candidate unknown %s', (_, overrides, day) => {
    expect(fspHistory('684', [{ ...am14, ...overrides }], day).atIssue).toBeUndefined()
  })

  const am13 = {
    ...am14,
    FSP_AMENDMENT_NUMBER: 13,
    LIFE_CYCLE_STATUS_CODE: 'PREVIOUS',
    AMENDMENT_APPROVAL_DATE: '2024-08-16',
    PLAN_START_DATE: '2024-08-16',
  }

  it('preserves an independently dated earlier candidate before later approval or commencement', () => {
    expect(fspHistory('684', [am13, am14], '2026-04-14').atIssue?.number).toBe(13)
    expect(fspHistory('684', [am13, am14], '2026-04-20').atIssue?.number).toBe(14)
    expect(fspHistory('684', [am13, { ...am14, PLAN_START_DATE: '2026-04-30' }], '2026-04-21').atIssue?.number).toBe(13)
  })

  it.each([
    ['unknown start', { PLAN_START_DATE: undefined }, '2026-04-21'],
    ['unknown end', { PLAN_END_DATE: undefined }, '2026-04-21'],
    ['inverted term', { PLAN_END_DATE: '2026-04-13' }, '2026-04-21'],
    ['lapsed term', { PLAN_END_DATE: '2029-07-29' }, '2029-07-30'],
    ['unknown approval', { AMENDMENT_APPROVAL_DATE: undefined }, '2026-04-21'],
  ])('does not fall back to a previous amendment when the newer one has %s', (_, overrides, day) => {
    expect(fspHistory('684', [am13, { ...am14, ...overrides }], day).atIssue).toBeUndefined()
  })

  it('does not choose whichever equally ranked conflicting approval row arrived first', () => {
    const other = { ...am14, PLAN_END_DATE: '2029-07-31' }
    expect(fspHistory('684', [am14, other], '2026-04-20').atIssue).toBeUndefined()
    expect(fspHistory('684', [other, am14], '2026-04-20').atIssue).toBeUndefined()
  })
})

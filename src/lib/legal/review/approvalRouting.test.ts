import { describe, expect, it } from 'vitest'
import { parseApprovalCase, type ApprovalCase, type ApprovalContext } from './approvalCase'
import { approvalBasis, approvalReview, approvalRoute } from './approvalRouting'
import { emptyReviewCase, parseReviewCase } from './reviewCase'
import { parseRoadLegal } from '@/pages/dev-forestry-roads/legal/roadLegalRecord'

const date = '2026-11-17'
const crownRoad = { activity: 'construct-road', land: 'crown', district: 'DPG' } as const
const timberSale: ApprovalContext = { ...crownRoad, proponent: 'timber-sale-holder', tenure: 'timber-sale' }
const licensee: ApprovalContext = { ...crownRoad, proponent: 'crown-licensee', tenure: 'other-eligible' }

describe('forestry approval pathways', () => {
  it('routes the same Crown road differently for BCTS, a sale licence holder, and another licensee', () => {
    const gov = approvalRoute({ ...crownRoad, proponent: 'timber-sales-manager' }, date)
    const tsl = approvalRoute(timberSale, date)
    const other = approvalRoute(licensee, date)
    expect(gov.steps).toMatchObject([{ id: 'government-road', law: { label: expect.stringContaining('§121') } }])
    expect(tsl.steps).toMatchObject([
      {
        id: 'road-permit',
        authority: expect.stringMatching(/^Timber Sales Manager/),
        law: { label: expect.stringContaining('115') },
      },
    ])
    expect(other.steps).toMatchObject([
      {
        id: 'road-permit',
        authority: 'District Manager / Regional Executive Director',
        matrix: { label: expect.stringContaining('July 2026') },
      },
    ])
  })

  it('distinguishes Forest Service Road use, non-FSR maintenance and construction', () => {
    const use = approvalRoute({ ...licensee, activity: 'use-fsr' }, date)
    expect(use.steps.map((s) => s.id)).toEqual(['road-use-permit', 'road-use-exemption'])
    expect(approvalRoute({ ...licensee, activity: 'maintain-road' }, date).steps.map((s) => s.id)).toEqual([
      'road-permit',
    ])
  })

  it('shows different FOM obligations and the same written exemption authority', () => {
    const bcts = approvalRoute({ ...timberSale, activity: 'map-exemption' }, date)
    const privateCompany = approvalRoute({ ...licensee, activity: 'map-exemption' }, date)
    expect(bcts.notice).toContain('§15.2')
    expect(privateCompany.notice).toContain('§15.1')
    expect(bcts.steps).toEqual(privateCompany.steps)
    expect(bcts.steps[0].authority).toContain('District Manager')
  })

  it('keeps consent and decision separate under FPPR §91 and §92', () => {
    for (const activity of ['practice-exemption', 'wildlife-exemption'] as const) {
      const context = { ...timberSale, activity, timberSalesPlan: 'yes' } as const
      expect(approvalRoute({ ...context, timberSalesPlan: undefined }, date).steps).toEqual([])
      expect(approvalRoute({ ...context, timberSalesPlan: 'no' }, date).steps.map((s) => s.id)).toEqual([activity])
      expect(approvalReview({ context }, date, 'same-road').steps).toMatchObject([
        { id: 'tsm-consent', waitingOnConsent: false },
        { id: activity, waitingOnConsent: true },
      ])
      const basis = approvalBasis(context, date, 'same-road')
      const consent = {
        basis,
        record: { by: 'TSM', date, reference: 'memo', area: 'segment 2', outcome: 'granted' as const },
      }
      expect(
        approvalReview({ context, records: { 'tsm-consent': consent } }, date, 'same-road').steps[1].waitingOnConsent,
      ).toBe(false)
    }
  })

  it('asks for confirmation for missing facts, private and mixed land, multiple districts and unverified dates', () => {
    for (const context of [
      {},
      { ...licensee, land: 'private' },
      { ...licensee, land: 'mixed' },
      { ...licensee, tenure: undefined },
    ] as ApprovalContext[]) {
      expect(approvalRoute(context, date)).toMatchObject({ confirm: true, steps: [] })
    }
    expect(approvalRoute({ ...licensee, district: 'multiple' }, date).confirm).toBe(true)
    expect(approvalRoute(licensee, '2025-11-17')).toMatchObject({ confirm: true, steps: [] })
    expect(approvalRoute(licensee, '2026-12-08')).toMatchObject({ confirm: true, steps: [] })
  })

  it('retains evidence without accepting it after a scope, proponent or date change', () => {
    const road = 'alignment-a'
    const basis = approvalBasis(licensee, date, road)
    const record = {
      by: 'District Manager',
      date,
      reference: 'RP-123',
      area: '0–200 m',
      conditions: 'No summer work',
      outcome: 'granted' as const,
    }
    const approval: ApprovalCase = { context: licensee, records: { 'road-permit': { basis, record } } }
    expect(approvalReview(approval, date, road).steps[0].status).toBe('Decision recorded')
    expect(approvalReview(approval, date, 'alignment-b').steps[0].status).toBe('Recheck recorded evidence')
    expect(approvalReview(approval, '2026-11-18', road).steps[0].status).toBe('Recheck recorded evidence')
    expect(approvalReview({ ...approval, context: timberSale }, date, road).steps[0].status).toBe(
      'Recheck recorded evidence',
    )
    const empty = emptyReviewCase([], date)
    expect(parseReviewCase(empty)).toEqual(empty)
    const reopened = parseRoadLegal(JSON.parse(JSON.stringify({ road: { ...empty, approval } })))
    expect(reopened?.road?.approval?.records?.['road-permit']?.record).toEqual(record)
    expect(reopened?.road?.sets).toEqual({})
    expect(parseApprovalCase({ context: { proponent: 'admin', district: 'x' } })?.context.proponent).toBeUndefined()
  })
})

import { describe, expect, it } from 'vitest'
import { releaseKey } from '../../../packages/legal-rules/src/contract'
import { defaults } from '@/lib/legal/library'
import { changeReviewDate, PROFILE_RELEASES } from '@/lib/legal/review/releaseHistory'
import { newReviewCase, scopeInstruments } from '@/lib/legal/review/scopes'
import { scenarioById, scenarioReview } from '@/lib/legal/scenarios/scenarios'
import { caseReleases } from './caseReleaseRows'
import { summarize, type ReviewFile } from './reviewFile'

describe('the releases a case is read against', () => {
  it('lists every instrument of the scope once, each in exactly one group', () => {
    const view = caseReleases('block', newReviewCase('block', '2026-11-20', defaults), defaults)
    expect(view.rows.map((r) => r.instrument)).toEqual(scopeInstruments('block'))
    expect(view.uncovered.length + view.covered.length + view.unused.length).toBe(view.rows.length)
    for (const row of view.rows) expect(row.releases.filter((r) => r.inUse).length).toBe(row.chosen ? 1 : 0)
  })

  it('puts the instruments no release holds first and counts their rules as the review does', () => {
    const review = scenarioReview(scenarioById('dry-creek')!, defaults).review
    const view = caseReleases('block', review, defaults)
    expect(view.uncovered.length).toBeGreaterThan(0)
    for (const row of view.uncovered) expect(['before', 'after', 'between', 'other']).toContain(row.coverage.kind)
    for (const row of view.covered) expect(row.releases.find((r) => r.inUse)?.holds).toBe(true)
    // The same figure Findings by case prints as not assessed.
    const file: ReviewFile = {
      format: 'pgmaps-legal-review/v1',
      cases: [{ id: 'case-1', name: 'Dry Creek', scope: 'block', review }],
    }
    expect(view.rulesNotAssessed).toBe(summarize(file, defaults)[0].notAssessed)
  })

  it('draws a span wide enough for the case date', () => {
    const early = changeReviewDate(newReviewCase('block'), '1999-05-01', PROFILE_RELEASES, defaults)
    const view = caseReleases('block', early, defaults)
    expect(view.span.from <= '1999-05-01').toBe(true)
    expect(view.span.through > view.span.from).toBe(true)
  })

  it('reads an instrument taken out of the case as unused, never as not assessed', () => {
    const review = newReviewCase('block', '2026-11-20', defaults)
    const without = { ...review, selected: review.selected.filter((k) => !k.startsWith('bc.fppr@')) }
    const view = caseReleases('block', without, defaults)
    expect(view.unused.map((r) => r.instrument)).toEqual(['bc.fppr'])
    expect(view.uncovered.some((r) => r.instrument === 'bc.fppr')).toBe(false)
    expect(
      view.rows
        .find((r) => r.instrument === 'bc.fppr')
        ?.releases.some((r) => r.key === releaseKey(defaults.find((p) => p.id === 'bc.fppr')!)),
    ).toBe(true)
  })
})

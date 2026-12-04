import { describe, expect, it } from 'vitest'
import { assess } from '../../../../packages/legal-rules/engine/evaluate'
import { parseFacts, releaseKey } from '../../../../packages/legal-rules/src/contract'
import { defaults } from '../library'
import { REVIEW_SCOPES } from '../review/scopes'
import { replayOn, SCENARIOS, scenarioById, scenarioDates, scenarioReview } from './scenarios'

const run = (review: ReturnType<typeof scenarioReview>['review']) => {
  const packs = defaults.filter((p) => review.selected.includes(releaseKey(p)))
  return assess(review.date, packs, Object.values(review.sets))
}

describe('example scenarios', () => {
  it('have unique ids, a scope with releases, and dates in order of their own list', () => {
    expect(new Set(SCENARIOS.map((s) => s.id)).size).toBe(SCENARIOS.length)
    for (const s of SCENARIOS) {
      expect(REVIEW_SCOPES[s.scope].releases.length, s.id).toBeGreaterThan(0)
      expect(scenarioDates(s)[0].date === s.date || s.dates?.some((d) => d.date === s.date), s.id).toBe(true)
    }
  })

  it('give every answer to a release that asks it, on every date they offer', () => {
    for (const s of SCENARIOS)
      for (const { date } of scenarioDates(s)) {
        const { review, dropped } = scenarioReview(s, defaults, date)
        expect(review.date).toBe(date)
        // An answer is dropped only where that date's release does not ask it, never on the scenario's own date.
        if (date === s.date) expect(dropped, `${s.id} on ${date}`).toEqual([])
        for (const [key, set] of Object.entries(review.sets)) {
          const pack = defaults.find((p) => releaseKey(p) === key)!
          expect(() => parseFacts(set, pack), `${s.id} ${key}`).not.toThrow()
          expect(set.source).toContain('Example scenario')
        }
      }
  })

  it('read as each scenario says, through the shared evaluator', () => {
    for (const s of SCENARIOS) {
      expect(s.expect.length, `${s.id} has something to look for`).toBeGreaterThan(0)
      for (const e of s.expect) {
        const { review } = scenarioReview(s, defaults, e.date)
        const release = run(review).releases.find((r) => r.pack.id === e.instrument)
        expect(release, `${s.id}: ${e.instrument} on ${e.date}`).toBeDefined()
        const finding = release!.findings.find((f) => f.rule === e.rule)
        expect(finding?.status, `${s.id}: ${e.rule} on ${e.date}`).toBe(e.status)
        if (e.exception)
          expect(
            finding && 'exception' in finding ? finding.exception?.standing : undefined,
            `${s.id}: ${e.rule}`,
          ).toBe(e.exception)
      }
    }
  })

  it('a back-test case moves between its dates on the dated releases', () => {
    const s = scenarioById('backtest-replay')!
    const harvest = scenarioReview(s, defaults, '2016-11-16').review
    expect(harvest.selected).toContain('bc.fppr@1.3.2014063001')
    const permit = replayOn(s, harvest, '1999-06-01', defaults, true)
    expect(permit.date).toBe('1999-06-01')
    expect(permit.selected).toContain('bc.fppr@1.4.0')
    // A case the reviewer has changed is carried as any date change carries it, keeping its answers.
    const carried = replayOn(s, harvest, '2026-11-17', defaults, false)
    expect(carried.selected).toContain('bc.fppr@1.4.0')
    expect(carried.sets['bc.fppr@1.4.0']?.facts.find((f) => f.id === 'nar')?.value).toBe(75)
  })

  it('keep no place of the back-test’s harvested blocks: only examples carry a shape', () => {
    for (const s of SCENARIOS) if (s.kind !== 'example') expect(s.shape, s.id).toBeUndefined()
  })
})

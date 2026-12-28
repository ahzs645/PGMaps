import { describe, expect, it } from 'vitest'
import { reviewOutcome } from './outcome'

const counts = (c: Partial<Record<string, number>>) => ({
  counts: {
    raised: 0,
    exception: 0,
    applies: 0,
    openRules: 0,
    questions: 0,
    answered: 0,
    follows: 0,
    notTriggered: 0,
    notApplicable: 0,
    notAssessed: 0,
    rules: 10,
    ...c,
  },
})

describe('where a review stands', () => {
  it('is not finished while a question is open, whatever is raised', () => {
    const o = reviewOutcome(counts({ questions: 2, openRules: 3, raised: 1 }), '2026-11-27')
    expect(o).toMatchObject({ kind: 'unanswered', finished: false })
    expect(o.headline).toBe('Not finished: 2 questions to answer, 1 raised so far')
  })

  it('is not finished while a rule waits on a measurement no question asks', () => {
    expect(reviewOutcome(counts({ openRules: 1 }), '2026-11-27').kind).toBe('unanswered')
  })

  it('names the rules to check once every question is answered, and the exception claimed', () => {
    const o = reviewOutcome(counts({ raised: 2, exception: 1, applies: 1 }), '2026-11-27')
    expect(o).toMatchObject({ kind: 'toCheck', finished: true, headline: 'Finished: 2 rules to check' })
    expect(o.next.join(' ')).toMatch(/has a claimed exception/)
    expect(o.next.join(' ')).toMatch(/1 law or objective applies/)
  })

  it('never reads rules outside the date as clear', () => {
    const o = reviewOutcome(counts({ notAssessed: 1 }), '2001-01-01')
    expect(o.kind).toBe('notAssessed')
    expect(o.next[0]).toMatch(/^1 rule belongs to releases that do not cover 2001-01-01/)
  })

  it('says a clear review approves nothing', () => {
    const o = reviewOutcome(counts({}), '2026-11-27')
    expect(o).toMatchObject({ kind: 'clear', finished: true })
    expect(o.next.join(' ')).toMatch(/approves nothing/)
  })
})

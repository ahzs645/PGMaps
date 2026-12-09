import { describe, expect, it } from 'vitest'
import { defaults } from '@/lib/legal/library'
import { filterQuery, matchesQuery, questionSearchText, rulesOf } from './questionFilter'
import { plainQuestion } from './questionWording'

const operations = defaults.find(
  (p) => p.id === 'bc.forest-operations' && p.rules.length > 0 && p.facts.some((f) => f.id === 'review-days'),
)!
const reviewDays = { fact: operations.facts.find((f) => f.id === 'review-days')! }
const rule = operations.rules[0]!
const other = defaults.find((p) => p.id !== operations.id && p.rules.length > 0)!
const otherRule = other.rules[0]!

const matches = (typed: string, decides = rulesOf(operations, [rule.id])) =>
  matchesQuery(filterQuery(typed), questionSearchText(operations, reviewDays, decides))

describe('the question filter', () => {
  it('reads the typed text with its ends trimmed, its case ignored and its spaces run together', () => {
    expect(filterQuery('  Public   REVIEW\t')).toBe('public review')
    expect(filterQuery('   ')).toBe('')
  })

  it('keeps every question while nothing is typed', () => {
    expect(matches('')).toBe(true)
    expect(matches('   ')).toBe(true)
  })

  it('matches the question as shown, in its plain wording', () => {
    const plain = plainQuestion(operations.id, 'review-days')!
    expect(plain).toBeTruthy()
    expect(matches(plain.slice(0, 30).toUpperCase())).toBe(true)
    expect(matches('open for   public review')).toBe(true)
  })

  it('matches the release’s own wording and the fact’s id', () => {
    expect(matches('publicly available')).toBe(true)
    expect(matches('review-days')).toBe(true)
  })

  it('matches the rules it decides by id, title and provision, and the instruments they belong to', () => {
    expect(matches(rule.id)).toBe(true)
    expect(matches(rule.title)).toBe(true)
    if (rule.provision) expect(matches(rule.provision)).toBe(true)
    expect(matches(operations.title)).toBe(true)
    // A rule of another release that waits on the same question brings its instrument in.
    expect(matches(other.title, [])).toBe(false)
    expect(matches(other.title, [...rulesOf(operations, [rule.id]), ...rulesOf(other, [otherRule.id])])).toBe(true)
    expect(matches(otherRule.title, rulesOf(other, [otherRule.id]))).toBe(true)
  })

  it('never matches across two parts, or text the question does not hold', () => {
    expect(matches('zzz no such words')).toBe(false)
    expect(matches(`${operations.title.slice(-4)} ${rule.id.slice(0, 3)}`)).toBe(false)
  })

  it('names a rule it cannot find by its id', () => {
    expect(rulesOf(operations, ['no-such-rule'])).toEqual([
      { pack: operations, rule: 'no-such-rule', title: 'no-such-rule', provision: '' },
    ])
  })
})

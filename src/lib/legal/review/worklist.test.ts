import { describe, expect, it } from 'vitest'
import { assess } from '../../../../packages/legal-rules/engine/evaluate'
import { releaseKey } from '../../../../packages/legal-rules/src/contract'
import { defaults } from '@/lib/legal/library'
import { scenarioById, scenarioReview } from '@/lib/legal/scenarios/scenarios'
import { setLinkedFact } from './linkedFacts'
import { caseInputs } from './measurements'
import { findingCounts, questions, type Question } from './questions'
import type { ReviewCase } from './reviewCase'
import { REVIEW_SCOPES, scopeInstruments } from './scopes'
import { reviewLinks, splitQuestion, worklist } from './worklist'

/** A case as the shared review evaluates it, with nothing measured by the tool. */
function read(review: ReviewCase, scope: keyof typeof REVIEW_SCOPES = 'block') {
  const instruments = scopeInstruments(scope)
  const packs = defaults.filter((p) => instruments.includes(p.id) && review.selected.includes(releaseKey(p)))
  const releases = assess(review.date, packs, caseInputs(packs, review, [], { measures: [] })).releases
  const asked = new Map<string, Question[]>(
    releases.map((r) => [releaseKey(r.pack), questions(r.pack, r.facts, r.findings, new Set())]),
  )
  return { packs, releases, asked, list: worklist(review, releases, asked) }
}

const dryCreek = () => scenarioReview(scenarioById('dry-creek')!, defaults).review

describe('the review as a worklist', () => {
  it('counts every rule once, as the releases’ own summaries do', () => {
    const { releases, list } = read(dryCreek())
    const sum = (pick: (c: ReturnType<typeof findingCounts>) => number) =>
      releases.reduce((n, r) => n + pick(findingCounts(r.findings)), 0)
    expect(list.counts.raised).toBe(sum((c) => c.review))
    expect(list.counts.openRules).toBe(sum((c) => c.open))
    expect(list.counts.notAssessed).toBe(sum((c) => c.outsideDates))
    expect(list.counts.notTriggered + list.counts.notApplicable).toBe(sum((c) => c.clear + c.notApplicable))
    const { raised, openRules, notTriggered, notApplicable, notAssessed, rules } = list.counts
    expect(raised + openRules + notTriggered + notApplicable + notAssessed).toBe(rules)
  })

  it('puts the raised rule first, with the exception it relies on', () => {
    const { list } = read(dryCreek())
    expect(list.raised.map((r) => `${r.pack.id}:${r.finding.rule}`)).toEqual(['bc.fppr:limit-40'])
    expect(list.counts.exception).toBe(1)
  })

  it('never lists a rule outside its release’s dates as settled or as a question', () => {
    const { list } = read(dryCreek())
    expect(list.notAssessed.length).toBeGreaterThan(0)
    const undated = new Set(list.notAssessed.map((g) => releaseKey(g.gap.pack)))
    for (const g of list.notAssessed) expect(g.findings.length).toBe(g.gap.rules)
    for (const g of list.open) expect(undated.has(releaseKey(g.pack))).toBe(false)
    for (const g of list.settled) expect(undated.has(releaseKey(g.pack))).toBe(false)
  })

  it('asks each question once and names the rules waiting on it', () => {
    const { list, releases } = read(dryCreek())
    const all = list.open.flatMap((g) => g.questions)
    expect(all.length).toBe(list.counts.questions)
    for (const w of all) expect(w.decides.length, w.question.fact.id).toBeGreaterThan(0)
    // Every rule waiting on an answer is decided by a question in the list.
    const decided = new Set(all.flatMap((w) => w.decides.map((d) => `${releaseKey(d.pack)}:${d.rule}`)))
    for (const r of releases)
      for (const f of r.findings)
        if (f.status === 'missing_evidence') expect(decided.has(`${releaseKey(r.pack)}:${f.rule}`), f.rule).toBe(true)
    // Under a release, the question deciding the most rules is first.
    for (const g of list.open)
      for (const [i, w] of g.questions.entries())
        if (i) expect(g.questions[i - 1].decides.length).toBeGreaterThanOrEqual(w.decides.length)
  })

  it('lists a question two instruments ask once, counting the rules of both', () => {
    // On a current date land status, the PMFL pack and the woodlot pack all ask what land the block is on.
    const review = scenarioReview(scenarioById('woodlot-private')!, defaults).review
    const empty: ReviewCase = { ...review, sets: {} }
    const { list, packs, asked } = read(empty)
    const land = list.open.flatMap((g) => g.questions).filter((w) => w.question.fact.id === 'land')
    expect(land.length).toBe(1)
    const instruments = new Set(land[0].decides.map((d) => d.pack.id))
    expect(instruments.size).toBeGreaterThan(1)
    // Answered under the release that asks it, it is answered for the others and asked by none.
    const owner = land[0].pack
    const answered = setLinkedFact(empty, packs, owner, 'land', 'Crown land', { enteredIn: 'a test' })
    const after = read(answered)
    expect(after.list.open.flatMap((g) => g.questions).some((w) => w.question.fact.id === 'land')).toBe(false)
    expect(after.list.answered.flatMap((g) => g.questions).filter((q) => q.fact.id === 'land').length).toBe(1)
    expect(reviewLinks(empty, packs, asked).waiting(owner, land[0].question)).toBe(true)
  })

  it('lists the answers given under the release that asks them', () => {
    const { list } = read(dryCreek())
    const fppr = list.answered.find((g) => g.pack.id === 'bc.fppr')
    expect(fppr?.questions.map((q) => q.fact.id).sort()).toEqual(['applicable', 'holder', 'minor', 'nar', 'region'])
    expect(list.counts.answered).toBe(list.answered.reduce((n, g) => n + g.questions.length, 0))
  })
})

describe('a question’s label', () => {
  it('splits what is asked from what explains it', () => {
    expect(splitQuestion('What land is the block on? Crown land is land vested in the government.')).toEqual({
      ask: 'What land is the block on?',
      note: 'Crown land is land vested in the government.',
    })
  })
  it('leaves a label without a question alone', () => {
    expect(splitQuestion('Fibre recovery tenure holder')).toEqual({ ask: 'Fibre recovery tenure holder', note: '' })
    expect(splitQuestion('Is it adjacent (§65(1))?')).toEqual({ ask: 'Is it adjacent (§65(1))?', note: '' })
  })
})

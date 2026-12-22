import { describe, expect, it } from 'vitest'
import { assess } from '../../../../packages/legal-rules/engine/evaluate'
import { releaseKey } from '../../../../packages/legal-rules/src/contract'
import { defaults } from '@/lib/legal/library'
import { scenarioById, scenarioReview } from '@/lib/legal/scenarios/scenarios'
import { setLinkedFact } from './linkedFacts'
import { answeredInputs, caseFollowOns, caseInputs } from './measurements'
import { findingCounts, questions, type Question } from './questions'
import type { ReviewCase } from './reviewCase'
import { newReviewCase, REVIEW_SCOPES, scopeInstruments } from './scopes'
import { reviewLinks, shownQuestions, splitQuestion, worklist } from './worklist'

/** A case as the shared review evaluates it, with nothing measured by the tool. */
function read(review: ReviewCase, scope: keyof typeof REVIEW_SCOPES = 'block') {
  const instruments = scopeInstruments(scope)
  const packs = defaults.filter((p) => instruments.includes(p.id) && review.selected.includes(releaseKey(p)))
  const releases = assess(review.date, packs, caseInputs(packs, review, [], { measures: [] })).releases
  const { follows } = caseFollowOns(packs, answeredInputs(packs, review, [], { measures: [] }), [])
  const followed = (id: string) => new Set(follows.filter((f) => f.pack.id === id).map((f) => f.fact.id))
  const asked = new Map<string, Question[]>(
    releases.map((r) => [releaseKey(r.pack), questions(r.pack, r.facts, r.findings, new Set(), followed(r.pack.id))]),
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

  it('lists a rule that only says a law applies apart from the rules raised', () => {
    const base = newReviewCase('block', '2026-11-27', defaults)
    const land = defaults.find((p) => p.id === 'bc.land-status' && base.selected.includes(releaseKey(p)))!
    const packs = defaults.filter((p) => base.selected.includes(releaseKey(p)))
    const { list, releases } = read(setLinkedFact(base, packs, land, 'land', 'Crown land'))
    expect(list.applies.map((a) => `${a.pack.id}:${a.finding.rule}`)).toContain('bc.land-status:frpa-reach')
    expect(list.raised.some((r) => r.finding.rule === 'frpa-reach')).toBe(false)
    const sum = (pick: (c: ReturnType<typeof findingCounts>) => number) =>
      releases.reduce((n, r) => n + pick(findingCounts(r.findings, r.pack.id)), 0)
    expect(list.counts.applies).toBe(sum((c) => c.applies))
    expect(list.counts.raised).toBe(sum((c) => c.review))
    // Without the instrument every raised rule counts as raised, as before.
    expect(releases.reduce((n, r) => n + findingCounts(r.findings).review, 0)).toBe(
      list.counts.raised + list.counts.applies,
    )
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

describe('the questions shown under a release', () => {
  it('lists the open questions as the worklist orders them until one is answered', () => {
    expect(shownQuestions(['a', 'b', 'c'], undefined, undefined)).toEqual(['a', 'b', 'c'])
  })
  it('keeps the question answered last where it was, and puts what it opened directly below', () => {
    // "b" was answered: it left the open list and opened "d" and "e".
    expect(shownQuestions(['a', 'd', 'e', 'c'], ['a', 'b', 'c'], 'b')).toEqual(['a', 'b', 'd', 'e', 'c'])
  })
  it('lets an earlier answer go once a later one is kept', () => {
    // "b" was answered, then "c": only "c" stays among the open ones.
    expect(shownQuestions(['a', 'd'], ['a', 'b', 'c', 'd'], 'c')).toEqual(['a', 'c', 'd'])
  })
})

describe('the order instruments are listed in', () => {
  it('follows the scope, so a block starts with the land it is on, and no question moves release', () => {
    const empty = { ...dryCreek(), date: '2026-11-20', sets: {} }
    const review = {
      ...empty,
      selected: read({ ...scenarioReview(scenarioById('woodlot-private')!, defaults).review, sets: {} }).packs.map(
        releaseKey,
      ),
    }
    const plain = read(review)
    const ordered = worklist(review, plain.releases, plain.asked, scopeInstruments('block'))
    expect(ordered.open[0].pack.id).toBe('bc.land-status')
    const asks = (l: typeof ordered) =>
      l.open.flatMap((g) => g.questions.map((q) => `${g.pack.id}:${q.question.fact.id}`)).sort()
    expect(asks(ordered)).toEqual(asks(plain.list))
    expect(ordered.counts).toEqual(plain.list.counts)
  })
})

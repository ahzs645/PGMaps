import { describe, expect, it } from 'vitest'
import { parsePack, releaseKey, type Pack, type Scalar } from '../../../../packages/legal-rules/src/contract'
import { addCrossing, copyStreamAnswers, setCrossingReview, updateCrossing } from '../edits'
import { samplePlan, type Plan, type ReviewCase } from '../plan'
import { setFact } from '@/lib/legal/review/caseEdits'
import { sameStream, STREAM_FACTS } from './sameStream'

const library: Pack[] = Object.values(
  import.meta.glob('../../../../packages/legal-rules/packs/*.json', { eager: true, import: 'default' }),
).map(parsePack)
const release = (key: string) => library.find((p) => releaseKey(p) === key)!
const water = release('bc.water-crossings@2.0.0')
const fppr = release('bc.fppr-crossings@1.0.0')

const answer = (review: ReviewCase, pack: Pack, answers: Record<string, Scalar>) =>
  Object.entries(answers).reduce((r, [id, value]) => setFact(r, pack, id, value), review)
const valueAt = (plan: Plan, key: string, pack: Pack, fact: string) =>
  plan.crossings!.find((c) => c.key === key)!.review.sets[releaseKey(pack)]?.facts.find((f) => f.id === fact)?.value

/** Four culverts on Block 1: three on one mapped stream, one on another. */
function culverts() {
  let plan = samplePlan()
  for (const label of ['C1', 'C2', 'C3', 'C4']) plan = addCrossing(plan, 'block-1', 'proposed', label).plan
  const [c1, c2, c3, c4] = plan.crossings!.map((c) => c.key)
  for (const [key, blueLineKey] of [
    [c1, 360000001],
    [c2, 360000001],
    [c3, 360000001],
    [c4, 360000002],
  ] as const)
    plan = updateCrossing(plan, key, { at: { stream: { blueLineKey } } })
  const first = plan.crossings![0]
  plan = setCrossingReview(
    plan,
    c1,
    answer(answer(first.review, fppr, { 'is-stream': true, 'listed-species': true, 'stream-gradient': 4 }), water, {
      'fish-bearing': true,
    }),
  )
  // C3 already holds a different answer to limb (a).
  const third = plan.crossings![2]
  plan = setCrossingReview(plan, c3, answer(third.review, fppr, { 'listed-species': false }))
  return { plan, c1, c2, c3, c4 }
}

describe('stream answers on the same mapped stream', () => {
  it('offers only questions about the stream, never where on it the crossing is', () => {
    expect(STREAM_FACTS.map((f) => f.fact)).toEqual([
      'is-stream',
      'listed-species',
      'no-listed-species',
      'fish-bearing',
    ])
    for (const local of ['stream-gradient', 'barrier-dry-upstream', 'barrier-no-habitat-upstream'])
      expect(STREAM_FACTS.some((f) => f.fact === local)).toBe(false)
  })

  it('lists the crossings on the same blue line key and what each lacks or holds differently', () => {
    const { plan, c1, c2, c3, c4 } = culverts()
    const stream = sameStream(plan, plan.crossings!.find((c) => c.key === c1)!, library)!
    expect(stream.blueLineKey).toBe(360000001)
    expect(stream.others.map((c) => c.key)).toEqual([c2, c3])
    const byFact = Object.fromEntries(stream.answers.map((a) => [a.fact, a]))
    expect(Object.keys(byFact).sort()).toEqual(['fish-bearing', 'is-stream', 'listed-species'])
    expect(byFact['listed-species'].to.map((c) => c.key)).toEqual([c2])
    expect(byFact['listed-species'].differs.map((d) => [d.record.key, d.value])).toEqual([[c3, false]])
    expect(byFact['is-stream'].to.map((c) => c.key)).toEqual([c2, c3])
    // Another stream, or a crossing with no stream, is never offered anything.
    expect(sameStream(plan, plan.crossings!.find((c) => c.key === c4)!, library)).toBeNull()
  })

  it('answers nothing for the others until Copy, then only where they had no answer', () => {
    const { plan, c1, c2, c3, c4 } = culverts()
    // Offering is not answering.
    expect(valueAt(plan, c2, fppr, 'listed-species')).toBeUndefined()
    const copied = copyStreamAnswers(plan, c1, library)
    expect(valueAt(copied, c2, fppr, 'is-stream')).toBe(true)
    expect(valueAt(copied, c2, fppr, 'listed-species')).toBe(true)
    expect(valueAt(copied, c2, water, 'fish-bearing')).toBe(true)
    expect(
      copied
        .crossings!.find((c) => c.key === c2)!
        .review.sets[releaseKey(fppr)].facts.find((f) => f.id === 'is-stream')!.evidence,
    ).toMatch(/^Copied from crossing C1, on the same mapped stream/)
    // A different answer is kept; the gradient, where the crossing is, is never copied.
    expect(valueAt(copied, c3, fppr, 'listed-species')).toBe(false)
    expect(valueAt(copied, c2, fppr, 'stream-gradient')).toBeUndefined()
    // A limb answered is never turned into another limb's answer.
    expect(valueAt(copied, c2, fppr, 'no-listed-species')).toBeUndefined()
    // The crossing on another stream is untouched.
    expect(copied.crossings!.find((c) => c.key === c4)).toBe(plan.crossings!.find((c) => c.key === c4))
    // Copying again changes nothing.
    expect(copyStreamAnswers(copied, c1, library)).toBe(copied)
  })
})

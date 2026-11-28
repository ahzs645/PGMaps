/**
 * Answers about the stream, given once and offered to the other crossings on the same mapped stream.
 *
 * Crossings are reviewed one at a time, but some questions are about the stream a crossing is on,
 * not the crossing: whether the watercourse is a stream, whether it is fish-bearing, and the fish
 * stream definition's limbs about which fish frequent it. Where several crossings of one block and
 * schedule sit on the same mapped stream (the same Freshwater Atlas blue line key), the answers one
 * crossing holds are offered to the others: copied only on the reviewer's click, only into a crossing
 * that has no answer to that question yet, each with a note saying where it came from. A crossing
 * that already holds a different answer keeps it, and the difference is listed.
 *
 * Each limb of the fish stream definition is its own question and is copied as its own answer:
 * nothing here derives one limb's answer from another's. Questions that depend on where on the stream
 * the crossing is (its gradient, a barrier below or above it) are never offered.
 *
 * The copy itself is `copyStreamAnswers` in `edits.ts`. DOM- and network-free.
 */
import { releaseKey, type Pack, type Scalar } from '../../../../packages/legal-rules/src/contract'
import type { Plan, ReviewCase } from '../plan'
import { crossingsOf, type CrossingRecord } from './record'

/** The questions about the stream rather than the crossing, by instrument. */
export const STREAM_FACTS: readonly { instrument: string; fact: string }[] = [
  { instrument: 'bc.fppr-crossings', fact: 'is-stream' },
  { instrument: 'bc.fppr-crossings', fact: 'listed-species' },
  { instrument: 'bc.fppr-crossings', fact: 'no-listed-species' },
  { instrument: 'bc.water-crossings', fact: 'fish-bearing' },
]

export interface StreamAnswer {
  pack: Pack
  fact: string
  label: string
  value: Scalar
  /** The crossings on the stream with no answer yet, which a copy fills. */
  to: CrossingRecord[]
  /** The crossings on the stream holding another answer, kept as they are. */
  differs: { record: CrossingRecord; value: Scalar }[]
}

export interface SameStream {
  blueLineKey: number
  /** The other crossings of the block and schedule on the stream. */
  others: CrossingRecord[]
  answers: StreamAnswer[]
}

export const packOf = (review: ReviewCase, library: Pack[], instrument: string) =>
  library.find((p) => p.id === instrument && review.selected.includes(releaseKey(p)))
const valueOf = (review: ReviewCase, pack: Pack, fact: string): Scalar | null =>
  review.sets[releaseKey(pack)]?.facts.find((f) => f.id === fact)?.value ?? null

/**
 * The crossings on the same mapped stream as `record`, and which of its stream answers the others
 * lack or hold differently; `null` when it has no blue line key or no other crossing shares it.
 */
export function sameStream(plan: Plan, record: CrossingRecord, library: Pack[]): SameStream | null {
  const key = record.at?.stream?.blueLineKey
  if (key === undefined) return null
  const others = crossingsOf(plan, record.block, record.schedule).filter(
    (c) => c.key !== record.key && c.at?.stream?.blueLineKey === key,
  )
  if (!others.length) return null
  const answers: StreamAnswer[] = []
  for (const { instrument, fact } of STREAM_FACTS) {
    const pack = packOf(record.review, library, instrument)
    const question = pack?.facts.find((f) => f.id === fact)
    const value = pack ? valueOf(record.review, pack, fact) : null
    if (!pack || !question || value === null) continue
    const to: CrossingRecord[] = []
    const differs: StreamAnswer['differs'] = []
    for (const other of others) {
      // The other crossing answers under its own release, which must ask the same question.
      const theirs = packOf(other.review, library, instrument)
      if (!theirs?.facts.some((f) => f.id === fact)) continue
      const held = valueOf(other.review, theirs, fact)
      if (held === null) to.push(other)
      else if (JSON.stringify(held) !== JSON.stringify(value)) differs.push({ record: other, value: held })
    }
    if (to.length || differs.length) answers.push({ pack, fact, label: question.label, value, to, differs })
  }
  return { blueLineKey: key, others, answers }
}

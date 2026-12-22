/**
 * One reading of a review case: the evaluator's report on its date, the questions each release
 * asks, the worklist and where the review stands. The review (`CaseReview`) and a tool's own summary
 * of it read this one derivation, so a count shown beside the review is the review's own.
 *
 * DOM- and network-free.
 */
import { assess } from '../../../../packages/legal-rules/engine/evaluate'
import type { Measurement } from '../../../../packages/legal-rules/engine/spatialFacts'
import { releaseKey, type Pack } from '../../../../packages/legal-rules/src/contract'
import { withFollowOns } from './followOns'
import { answeredInputs, boundHere, caseFollowOns } from './measurements'
import { reviewOutcome } from './outcome'
import { dateGaps, questions } from './questions'
import type { ReviewCase } from './reviewCase'
import { reviewLinks, worklist } from './worklist'

export interface CaseReadingOptions {
  /** Every release this browser has. */
  library: readonly Pack[]
  /** The instruments the case may use, in the scope's order. */
  instruments: readonly string[]
  review: ReviewCase
  measurements: Measurement[]
  /** The calculations this tool runs; absent, every bound fact is measured. */
  measures?: readonly string[]
  enteredIn: string
}

export function readCase({ library, instruments, review, measurements, measures, enteredIn }: CaseReadingOptions) {
  const packs = library.filter((p) => instruments.includes(p.id) && review.selected.includes(releaseKey(p)))
  let report: ReturnType<typeof assess> | undefined
  let problem = ''
  const given = answeredInputs(packs, review, measurements, { measures, enteredIn })
  const { follows, atOdds } = caseFollowOns(packs, given, measures)
  try {
    report = assess(review.date, packs, withFollowOns(given, follows))
  } catch (e) {
    problem = e instanceof Error ? e.message : 'The review could not be evaluated.'
  }
  const releases = report?.releases ?? []
  // Every release's questions first, so a question two instruments ask is asked under one of them.
  const askedBy = new Map(
    releases.map((release) => {
      const measured = new Set(boundHere(release.pack, measures).map((b) => b.fact))
      const followed = new Set(follows.filter((f) => f.pack.id === release.pack.id).map((f) => f.fact.id))
      return [
        releaseKey(release.pack),
        questions(release.pack, release.facts, release.findings, measured, followed),
      ] as const
    }),
  )
  const list = worklist(review, releases, askedBy, instruments)
  return {
    packs,
    /** Empty when the case was evaluated; else why it was not. */
    problem,
    releases,
    // A release that does not cover the date assessed none of its rules: said plainly, never as "does not apply".
    gaps: dateGaps(review.date, releases),
    askedBy,
    /** Questions another answer settles, and answers another answer disagrees with. */
    follows,
    atOdds,
    links: reviewLinks(review, packs, askedBy),
    list,
    outcome: reviewOutcome(list, review.date),
  }
}

export type CaseReading = ReturnType<typeof readCase>

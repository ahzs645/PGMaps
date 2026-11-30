/**
 * One legal review case, the unit every tool reviews: a block in the block planner, a stream
 * crossing, a view in visual quality, a crossing on a designed road. A case is the releases chosen,
 * the assessment date and the facts entered per release; it is the same shape wherever it is kept,
 * so the shared review (`@/components/legal/CaseReview`) and the rules below read any tool's case.
 *
 * What a tool measures reaches a case only as `Measurement`s handed to the review (see
 * `measurements.ts`), never written into its facts: the reviewer's answers stay the reviewer's.
 * DOM- and network-free.
 */
import type { FactSet } from '../../../../packages/legal-rules/src/contract'

/** One legal review case: the releases chosen, the assessment date and the facts entered per release. */
export interface ReviewCase {
  selected: string[]
  date: string
  /** Checked against their packs when the review opens (`parseFacts`). */
  sets: Record<string, FactSet>
}

/** A public record bearing on an exception a release lists: what it says, and its date when it has one. */
export interface ExceptionSignal {
  /** The instrument whose rules list the exception (`bc.fppr`, `bc.forest-permits`). */
  pack: string
  exception: string
  /** The record it comes from, as the tool that read it names it. */
  record: string
  text: string
  date?: string
}

/** A case using `releases` on `date`, with nothing answered. */
export const emptyReviewCase = (releases: readonly string[], date: string): ReviewCase => ({
  selected: [...releases],
  date,
  sets: {},
})

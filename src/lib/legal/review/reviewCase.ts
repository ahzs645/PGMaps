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
import { parseApprovalCase, type ApprovalCase } from './approvalCase'

/** One legal review case: the releases chosen, the assessment date and the facts entered per release. */
export interface ReviewCase {
  selected: string[]
  date: string
  /** Checked against their packs when the review opens (`parseFacts`). */
  sets: Record<string, FactSet>
  approval?: ApprovalCase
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
  /** The one rule it bears on, where the exception's id is shared by several (`fsp-result`). */
  rule?: string
  /** Offered only once the reviewer has chosen the exception: it supports a claim, never makes one. */
  evidenceOnly?: boolean
  /** The exception's evidence row it belongs in, when the release asks for one; else *Other evidence*. */
  row?: string
}

/** A case using `releases` on `date`, with nothing answered. */
export const emptyReviewCase = (releases: readonly string[], date: string): ReviewCase => ({
  selected: [...releases],
  date,
  sets: {},
})

const ISO_DATE = /^\d{4}-\d{2}-\d{2}$/
const MAX_RELEASES = 100

/**
 * A saved case read back tolerantly: undefined when it does not read as a case (so the tool starts
 * a fresh one), its releases kept as written, and only fact sets shaped as `pgmaps-legal-facts/v1`.
 * Each set's answers are checked against its pack when the review opens, as the planner does.
 */
export function parseReviewCase(raw: unknown): ReviewCase | undefined {
  if (!raw || typeof raw !== 'object' || Array.isArray(raw)) return undefined
  const value = raw as Record<string, unknown>
  if (typeof value.date !== 'string' || !ISO_DATE.test(value.date)) return undefined
  if (!Array.isArray(value.selected)) return undefined
  const selected = value.selected
    .filter((v): v is string => typeof v === 'string' && v.includes('@'))
    .slice(0, MAX_RELEASES)
  const sets: Record<string, FactSet> = {}
  const rawSets = value.sets && typeof value.sets === 'object' && !Array.isArray(value.sets) ? value.sets : {}
  for (const [key, set] of Object.entries(rawSets as Record<string, unknown>)) {
    if (!set || typeof set !== 'object') continue
    const s = set as Partial<FactSet>
    if (s.format !== 'pgmaps-legal-facts/v1' || typeof s.pack !== 'string' || typeof s.version !== 'string') continue
    if (!Array.isArray(s.facts)) continue
    sets[key] = s as FactSet
  }
  const approval = parseApprovalCase(value.approval)
  return { selected, date: value.date, sets, ...(approval ? { approval } : {}) }
}

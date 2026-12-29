/**
 * Review scopes: what a review case is about, and so which instruments it starts with. Every tool
 * that reviews law picks a scope rather than its own list of releases, so the forestry profile
 * (`packages/legal-rules/forestry-profile.json`) stays the one place that says which releases a
 * block, a crossing, a view or a road is reviewed against.
 *
 * | Scope       | Profile list       | Reviewed in                                                |
 * | ----------- | ------------------ | ---------------------------------------------------------- |
 * | `block`     | `blockReleases`    | the block planner, the legal review tool                   |
 * | `crossing`  | `crossingReleases` | the block planner's crossings, the road designer's crossings |
 * | `landscape` | `releases`         | the block planner's landscape review                       |
 * | `view`      | `viewReleases`     | visual quality, once per view                              |
 * | `road`      | `roadReleases`     | the road designer, once per road                           |
 *
 * To review a new kind of thing: add its list to the profile (its current release first, dated
 * releases after it, as `releaseHistory.ts` reads them), add a scope here, and hand the shared
 * review (`@/components/legal/CaseReview`) the case `newReviewCase` makes. What the tool measures
 * goes in as `Measurement`s (`measurements.ts`), never as answers.
 * DOM- and network-free.
 */
import type { Pack } from '../../../../packages/legal-rules/src/contract'
import profile from '../../../../packages/legal-rules/forestry-profile.json'
import { instrumentOf } from './caseEdits'
import { currentReleases, releasesOn } from './releaseHistory'
import type { ReviewCase } from './reviewCase'

export type ReviewScopeId = 'block' | 'crossing' | 'landscape' | 'view' | 'road'

export interface ReviewScope {
  id: ReviewScopeId
  /** What one case is, in the review's own words. */
  label: string
  /** What the questions shared by several provisions are grouped under (`CaseReview`'s `caseLabel`). */
  caseLabel: string
  /** The profile's releases for this scope, each instrument's current release first. */
  releases: readonly string[]
}

const list = (key: string): readonly string[] => {
  const value = (profile as unknown as Record<string, unknown>)[key]
  return Array.isArray(value) ? value.filter((v): v is string => typeof v === 'string') : []
}

export const REVIEW_SCOPES: Record<ReviewScopeId, ReviewScope> = {
  block: { id: 'block', label: 'Block', caseLabel: 'Whole block', releases: list('blockReleases') },
  crossing: {
    id: 'crossing',
    label: 'Stream crossing',
    caseLabel: 'Whole crossing',
    releases: list('crossingReleases'),
  },
  landscape: { id: 'landscape', label: 'Landscape', caseLabel: 'Whole landscape', releases: list('releases') },
  view: { id: 'view', label: 'View', caseLabel: 'Whole view', releases: list('viewReleases') },
  road: { id: 'road', label: 'Road', caseLabel: 'Whole road', releases: list('roadReleases') },
}

/** The date a case starts on when nothing else gives one. */
export const DEFAULT_ASSESSMENT_DATE: string = profile.assessmentDate

/** The instruments a scope reviews, one id each, in the profile's order. */
export const scopeInstruments = (scope: ReviewScopeId): string[] => [
  ...new Set(REVIEW_SCOPES[scope].releases.map(instrumentOf)),
]

/**
 * A new case for `scope` on `date`. With the library, each instrument takes the release whose
 * window holds the date (`releasesOn`); without it, each instrument's current release.
 */
export function newReviewCase(
  scope: ReviewScopeId,
  date: string = DEFAULT_ASSESSMENT_DATE,
  library?: readonly Pack[],
): ReviewCase {
  const entries = REVIEW_SCOPES[scope].releases
  return { selected: library ? releasesOn(date, entries, library) : currentReleases(entries), date, sets: {} }
}

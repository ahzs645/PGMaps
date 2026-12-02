/**
 * The releases one case is read against, as the Releases pane lists them: one row an instrument of
 * the case's scope, the release in use, whether it holds the case's date, and when it does not,
 * what the library holds round that date (`dateCoverage`). Rows whose release does not hold the
 * date come first: those are the instruments whose rules were not assessed.
 *
 * Read from the library and the profile every time, never stored. DOM- and network-free.
 */
import { releaseKey, type Pack } from '../../../packages/legal-rules/src/contract'
import { instrumentOf } from '@/lib/legal/review/caseEdits'
import { covers, dateCoverage, type DateCoverage } from '@/lib/legal/review/releaseHistory'
import type { ReviewCase } from '@/lib/legal/review/reviewCase'
import { REVIEW_SCOPES, scopeInstruments, type ReviewScopeId } from '@/lib/legal/review/scopes'
import { instrumentRows, timelineSpan, type ReleaseRow } from '@/pages/legal-workbench/packageIndex'

export interface CaseReleaseOption extends ReleaseRow {
  /** The release the case uses for this instrument. */
  inUse: boolean
  /** Its window holds the case's date. */
  holds: boolean
}

export interface CaseReleaseRow {
  instrument: string
  title: string
  /** The release in use; absent when the case does not use the instrument. */
  chosen?: Pack
  coverage: DateCoverage
  /** Rules of the release in use: assessed when it holds the date, not assessed when it does not. */
  rules: number
  /** Every release this browser has for the instrument, its current one first. */
  releases: CaseReleaseOption[]
}

export interface CaseReleases {
  rows: CaseReleaseRow[]
  /** Rows whose release in use does not hold the date. */
  uncovered: CaseReleaseRow[]
  covered: CaseReleaseRow[]
  unused: CaseReleaseRow[]
  /** Rules left unassessed across the uncovered rows. */
  rulesNotAssessed: number
  /** The years the timelines draw, wide enough for every window and the date. */
  span: { from: string; through: string }
}

export function caseReleases(scope: ReviewScopeId, review: ReviewCase, library: readonly Pack[]): CaseReleases {
  const wanted = scopeInstruments(scope)
  const all = instrumentRows(library).filter((r) => wanted.includes(r.id))
  const rows: CaseReleaseRow[] = wanted.flatMap((instrument) => {
    const row = all.find((r) => r.id === instrument)
    if (!row) return []
    const key = review.selected.find((k) => instrumentOf(k) === instrument)
    const chosen = row.releases.find((r) => r.key === key)?.pack
    return [
      {
        instrument,
        title: row.title,
        chosen,
        coverage: dateCoverage(review.date, instrument, key, REVIEW_SCOPES[scope].releases, library),
        rules: chosen?.rules.length ?? 0,
        releases: row.releases.map((r) => ({
          ...r,
          inUse: !!chosen && r.key === releaseKey(chosen),
          holds: covers(r.pack, review.date),
        })),
      },
    ]
  })
  const span = timelineSpan(all)
  const year = Number(review.date.slice(0, 4))
  const from = Number.isFinite(year) && `${year}-01-01` < span.from ? `${year}-01-01` : span.from
  const through = Number.isFinite(year) && `${year + 1}-01-01` > span.through ? `${year + 1}-01-01` : span.through
  const uncovered = rows.filter((r) => r.coverage.kind !== 'covered' && r.coverage.kind !== 'unused')
  return {
    rows,
    uncovered,
    covered: rows.filter((r) => r.coverage.kind === 'covered'),
    unused: rows.filter((r) => r.coverage.kind === 'unused'),
    rulesNotAssessed: uncovered.reduce((n, r) => n + r.rules, 0),
    span: all.length ? { from, through } : span,
  }
}

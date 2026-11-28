/**
 * The dates a stored text of the law was in force, read from its history
 * (`catalogue/generated/history/<source>.history.json`, written by
 * `scripts/legal-rules/import_bclaws_versions.py`): every archived consolidation's section
 * fingerprints, and the dates BC Laws' point-in-time record lists a change to each section.
 *
 * A dated release's window is held to `textWindow` over the sections it cites: no recorded change
 * to them inside it, every consolidation inside it printing them as the stored version does, and an
 * edge that is either a recorded change date or a consolidation that prints the same words. A change
 * the record does not list (an editorial correction, a Part added whole) is known only to fall
 * between two consolidations, so the days between them are left uncovered.
 * DOM- and network-free; the same rule as `window` in the import script.
 */

export interface ConsolidationRow {
  collection: string
  title: string
  date: string
  documentUrl: string | null
  xmlSha256?: string
  sectionCount?: number
  /** Section number → the first 16 hex characters of the SHA-256 of its printed blocks. */
  sections?: Record<string, string>
}
export interface LawHistory {
  sourceId: string
  pointInTime: { url: string; xmlSha256: string; changes: Record<string, string[]> }
  consolidations: ConsolidationRow[]
}
export interface TextWindow {
  from: string
  through: string
  /** The consolidations that print the same text across the window. */
  consolidations: string[]
}

const dayBefore = (iso: string) => {
  const d = new Date(iso + 'T00:00:00Z')
  d.setUTCDate(d.getUTCDate() - 1)
  return d.toISOString().slice(0, 10)
}

/**
 * The window over which the consolidation dated `at` prints `sections` (all its sections when
 * omitted) with the same words. A recorded change with no section named ("*") bounds every window.
 */
export function textWindow(history: LawHistory, at: string, sections?: readonly string[]): TextWindow {
  const rows = history.consolidations.filter((r) => r.sections)
  const i = rows.findIndex((r) => r.date === at)
  if (i < 0) throw Error(`${history.sourceId} has no consolidation dated ${at}`)
  const here = rows[i].sections!
  const names = sections ?? [...new Set(rows.flatMap((r) => Object.keys(r.sections!)))]
  const same = (r: ConsolidationRow) => names.every((n) => r.sections![n] === here[n])
  const touches = (listed: string[]) => !sections || listed.includes('*') || listed.some((n) => names.includes(n))
  const dates = Object.entries(history.pointInTime.changes)
    .filter(([, listed]) => touches(listed))
    .map(([d]) => d)
    .sort()
  let lo = i
  while (lo > 0 && same(rows[lo - 1])) lo--
  let hi = i
  while (hi < rows.length - 1 && same(rows[hi + 1])) hi++
  // A recorded date is an edge only where a consolidation on its far side confirms nothing else
  // changed in between; past the first or last consolidation read, the consolidation is the edge.
  // A change recorded between two consolidations that print the same words did not touch them.
  const before = dates.filter((d) => d <= rows[lo].date)
  const after = dates.filter((d) => d > rows[hi].date)
  const recordedFrom = before[before.length - 1]
  const from = recordedFrom && lo > 0 && rows[lo - 1].date < recordedFrom ? recordedFrom : rows[lo].date
  const recordedTo = after.length ? dayBefore(after[0]) : undefined
  const through = recordedTo && hi < rows.length - 1 && rows[hi + 1].date > recordedTo ? recordedTo : rows[hi].date
  return { from, through, consolidations: rows.slice(lo, hi + 1).map((r) => r.collection) }
}

/**
 * A release that reads a statute or regulation in a stored past version (`versionUrls`, the
 * consolidations' addresses). What the law reaches today is read from the other releases.
 */
export const readsPastText = (pack: { sources: { url: string }[] }, versionUrls: ReadonlySet<string>) =>
  pack.sources.some((s) => versionUrls.has(s.url))

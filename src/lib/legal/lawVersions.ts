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
  pdfSha256?: string
  method?:
    | 'archived-consolidation-xml'
    | 'point-in-time-pdf'
    | 'current-whole-xml-confirmation'
    | 'verified-consolidation-pdf'
  /** A whole point-in-time PDF prints its own period of effect on the document. */
  inForce?: { from: string; through: string }
  confirmedSections?: { through: string; sections: Record<string, string> }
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
export function textWindow(
  history: LawHistory,
  at: string,
  sections?: readonly string[],
  collection?: string,
): TextWindow {
  const isPdf = (r: ConsolidationRow) => r.method === 'point-in-time-pdf' || r.method === 'verified-consolidation-pdf'
  const datedPdf = history.consolidations.find(
    (r) =>
      r.date === at &&
      isPdf(r) &&
      (collection
        ? r.collection === collection
        : !history.consolidations.some((s) => s.date === at && s.sections && !isPdf(s))),
  )
  if (datedPdf) {
    const span = datedPdf.inForce
    if (!span || span.from > at || span.through < at)
      throw Error(`${history.sourceId} has no valid printed PDF window dated ${at}`)
    const confirmation = datedPdf.confirmedSections
    const through =
      datedPdf.method === 'verified-consolidation-pdf' &&
      sections?.length &&
      confirmation &&
      confirmation.through > span.through &&
      sections.every((id) => /^[a-f0-9]{64}$/.test(confirmation.sections[id] ?? '')) &&
      !Object.entries(history.pointInTime.changes).some(
        ([day, ids]) =>
          day > span.from &&
          day <= confirmation.through &&
          (ids.includes('*') || ids.some((id) => sections.includes(id))),
      )
        ? confirmation.through
        : span.through
    return { from: span.from, through, consolidations: [datedPdf.collection] }
  }
  // PDF extraction and CiviX XML have different block/table formatting. A difference in those
  // hashes is not evidence that the law changed; PDF periods use their own printed dates above.
  const rows = history.consolidations.filter((r) => r.sections && !isPdf(r))
  const i = rows.findIndex((r) => r.date === at && (!collection || r.collection === collection))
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

/** A section- and edition-specific reconciliation, not a normalization of BC Laws text.
 *
 * The signed OIC 17/2004, schedule p. 34 (PDF p. 35), already prints the inclusive
 * signs lost in loo103's HTML/XML. The matching cited sections in loo104 confirm
 * continuity except for those six glyphs. The complete older edition is used
 * only through the eve of the June 25 amendment. Raw source checks stay strict.
 */
export function early2018FpprPracticeWindow(
  history: LawHistory,
  at: string,
  sections: readonly string[],
  collection: string,
): TextWindow {
  const raw = textWindow(history, at, sections, collection)
  const through = '2018-06-24'
  if (history.sourceId !== 'bc.fppr' || at !== '2017-12-31' || collection !== 'loo103' || !sections.includes('52'))
    return raw
  const earlier = history.consolidations.find((row) => row.collection === collection && row.date === at)
  const later = history.consolidations.find((row) => row.collection === 'loo104' && row.date === '2018-12-31')
  if (earlier?.sections?.['52'] !== '9c5a3fefd46c27d7' || later?.sections?.['52'] !== '8883c3baccc7cf67') return raw
  const earlySections = earlier.sections
  const lateSections = later.sections
  if (sections.some((id) => id !== '52' && earlySections[id] !== lateSections[id])) return raw
  if (
    Object.entries(history.pointInTime.changes).some(
      ([day, ids]) => day > at && day <= later.date && (ids.includes('*') || ids.some((id) => sections.includes(id))),
    )
  )
    return raw
  // Another intermediate XML could invalidate the comparison. The two known
  // PDFs have their own printed windows and already show inclusive glyphs.
  if (
    history.consolidations.some(
      (row) =>
        row.date > at &&
        row.date < later.date &&
        !(
          row.method === 'point-in-time-pdf' &&
          ((row.collection === 'pit-2018-06-25' && row.date === '2018-06-25') ||
            (row.collection === 'pit-2018-12-10' && row.date === '2018-12-10')) &&
          row.sections?.['52'] === '4f4b85434725173c'
        ),
    )
  )
    return raw
  return { ...raw, through, consolidations: [...new Set([...raw.consolidations, later.collection])] }
}

/**
 * A dated reading, including fixed orders, or an older release that reads a stored past statute
 * or regulation. What the law reaches today is read from the other releases.
 */
export const readsPastText = (
  pack: { historical?: { baseVersion: string }; sources: { url: string }[] },
  versionUrls: ReadonlySet<string>,
) => !!pack.historical || pack.sources.some((s) => versionUrls.has(s.url))

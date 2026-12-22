/** A plan's amendments as a timeline: the newest first, with runs PGMaps has only the dates of kept together. DOM-free. */
import type { FspDate, FspRevision, FspText } from '@/lib/legal/fspText'

const dateOf = (r: FspRevision, kind: FspDate['kind']) => r.dates.find((d) => d.kind === kind)?.value
/** When an amendment took effect: its start, or the decision or approval where no start is on record. */
export const effectOf = (r: FspRevision) => dateOf(r, 'start') ?? dateOf(r, 'decision') ?? dateOf(r, 'approval')

/** Fewer than this in a row are listed one by one. */
const RUN = 3

export interface AmendmentTimeline {
  /** The last day of the term, from the newest edition that prints one. */
  ends?: FspDate
  /** Each entry is one amendment, or a run of those with dates only. */
  entries: FspRevision[][]
}

/** `current` is the amendment in force, which always has a line of its own. */
export function amendmentTimeline(text: FspText, current?: string): AmendmentTimeline {
  const newestDated = Math.max(...text.revisions.filter((r) => !r.label && effectOf(r)).map((r) => r.amendment))
  // With no date, a later number or a holder's own edition goes first, and an earlier number last.
  const place = (r: FspRevision) => effectOf(r) ?? (r.label || r.amendment > newestDated ? '9' : '0')
  const sorted = [...text.revisions].sort((a, b) => place(b).localeCompare(place(a)) || b.amendment - a.amendment)
  const bare = (r: FspRevision) =>
    r.text === 'not-catalogued' && !r.changes?.length && !!effectOf(r) && String(r.amendment) !== current
  const entries: FspRevision[][] = []
  for (const r of sorted) {
    const last = entries.at(-1)
    if (last && bare(r) && bare(last[0])) last.push(r)
    else entries.push([r])
  }
  return {
    ends: sorted.flatMap((r) => r.dates.filter((d) => d.kind === 'end')).at(0),
    entries: entries.flatMap((e) => (e.length < RUN ? e.map((r) => [r]) : [e])),
  }
}

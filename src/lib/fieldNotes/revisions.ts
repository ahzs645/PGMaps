/** Opt-in file sync. Each bundle has a linear history of complete snapshots.
 * A missing note never deletes a local note. Older versions can contain photos removed since then. */
import { maxFile, readNotes, serializeNotes, type FieldNote } from './notebook'
const format = 'pgmaps-team-notes/v1'
export type Revision = { at: string; notes: FieldNote[] }
export type History = Revision[]
export function revisionTitle(revision: Revision, index: number, count: number) {
  return (
    'v' +
    (count - index) +
    ' · ' +
    revision.at.slice(0, 16).replace('T', ' ') +
    ' UTC · ' +
    revision.notes.length +
    ' items'
  )
}
function limit(text: string) {
  if (
    text.length > maxFile ||
    text.replace(/[\u0080-\u{10ffff}]+/gu, (s) => encodeURIComponent(s).replace(/%../g, 'x')).length > maxFile
  )
    throw Error('Team file exceeds 32 MB. Keep the previous file and start a new history.')
}
export function writeRevision(notes: FieldNote[], history: History, at: string) {
  if (history.length >= 10) throw Error('Keep this file and start a new history after ten revisions.')
  const revisions = [{ at, notes }, ...history].map((r) => ({ at: r.at, data: JSON.parse(serializeNotes(r.notes)) }))
  const text = JSON.stringify({ pgmaps: format, revisions })
  limit(text)
  return text
}
export function readRevisions(text: string): History {
  limit(text)
  const raw = JSON.parse(text)
  if (raw?.pgmaps !== format || !Array.isArray(raw.revisions) || !raw.revisions.length || raw.revisions.length > 10)
    throw Error('Choose a PGMaps team JSON file.')
  return raw.revisions.map(({ at, data }: { at: string; data: unknown }) => {
    if (typeof at !== 'string' || !Number.isFinite(Date.parse(at)) || new Date(at).toISOString() !== at)
      throw Error('Invalid team revision date.')
    return { at, notes: readNotes(JSON.stringify(data)) }
  })
}
export function incomingCopies(incoming: FieldNote[], existing: Iterable<string>, newId: () => string) {
  const ids = new Set(existing)
  const copies = new Map(incoming.filter((n) => ids.has(n.id)).map((n) => [n.id, newId()]))
  return incoming.map((n) => {
    const copy = { ...n, id: copies.get(n.id) ?? n.id }
    if (n.submission) {
      const answers = { ...n.submission.answers }
      for (const q of n.submission.form.fields) {
        const id = answers[q.id]
        if (q.type === 'related' && typeof id === 'string') answers[q.id] = copies.get(id) ?? id
      }
      copy.submission = { ...n.submission, answers }
    }
    return copy
  })
}

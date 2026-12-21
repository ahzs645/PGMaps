import type { PhoneObservation } from '../observations/model'
import type { FieldIssue } from '../shared/roadDesigner'
import type { Destination } from '@/lib/fieldNotes/departure'
import type { FieldNote } from '@/lib/fieldNotes/notebook'
import type { entries } from './notes'

/** Select current device versions by stable ID without merging an old project over the crew's edits. */
export function matchingRecords(originals: FieldNote[], current: ReturnType<typeof entries>) {
  const ids = new Set<string>()
  const missing: string[] = []
  for (const note of originals) {
    const saved = current.get(note.id)
    if (saved?.note.kind === note.kind) ids.add(note.id)
    else missing.push(note.title || note.kind + ' ' + note.id)
  }
  return { ids, missing }
}

export function packDestinations(issue?: FieldIssue | null): Destination[] {
  return issue
    ? [
        { label: issue.label, points: issue.centreline },
        ...issue.checks.map((c) => ({ label: c.label, points: [c.coordinate] })),
      ]
    : []
}

/** The same scoped list feeds the preview, placemarks, filenames and KMZ bytes. */
export function exportGroups(observations: readonly PhoneObservation[], issues: readonly FieldIssue[]) {
  const groups = new Map<string | null, PhoneObservation[]>()
  for (const o of observations) {
    const group = groups.get(o.issueId) ?? []
    group.push(o)
    groups.set(o.issueId, group)
  }
  return [
    ...Array.from(groups, ([id, points]) => ({
      value: id === null ? 'none' : 'pack-' + id,
      label: id === null ? 'No pack' : (issues.find((i) => i.id === id)?.label ?? 'Removed pack · ' + id),
      points,
    })),
    ...(groups.size > 1 ? [{ value: 'all', label: 'All packs and unassigned points', points: observations }] : []),
  ]
}

type RecordPhotos = { label: string; files: string[] }
export async function missingPhotos(rows: RecordPhotos[], read: (name: string) => Promise<unknown>) {
  const problems: string[] = []
  for (const { label, files } of rows) {
    for (const [i, name] of files.entries()) {
      try {
        await read(name)
      } catch {
        problems.push(label + ' · photo ' + (i + 1) + ' is missing or unreadable.')
      }
    }
  }
  return problems
}

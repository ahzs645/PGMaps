/**
 * The crew's observations as the KML the road designer's **Import observations** reads
 * (`readObservations` in `src/pages/dev-forestry-roads/fieldReview.ts`, through `parseKml`).
 *
 * Each observation is a point placemark:
 * - `id` is the XML-safe form of the phone's observation id, which the designer reads as the placemark id (`kmlId`) and
 *   folds into its own key with the point's content, so importing the same file twice adds nothing;
 * - `<name>` names the issue, the check (or "note") and the UTC minute it was recorded;
 * - `<TimeStamp><when>` is the instant, kept by the reader as `timestamp`;
 * - `ExtendedData` carries `obs_id`, `issue_id`, `issue_label`, `check` and `check_id` (the only ways
 *   an observation joins a check), `note`, `position` (GPS or map), `accuracy_m` and `photo`.
 *
 * The file is a function of the observations alone: an unchanged observation is written the same
 * bytes every time, so the designer's content key does not change between exports. An edited
 * observation is new to the designer, which keeps both.
 *
 * Pure: no DOM, React Native or network access.
 */
import { fieldPlacemarkId, type FieldIssue } from '../shared/roadDesigner'
import type { PhoneObservation } from './model'

const xml = (value: string) =>
  value.replace(/[<>&"']/g, (c) => ({ '<': '&lt;', '>': '&gt;', '&': '&amp;', '"': '&quot;', "'": '&apos;' })[c]!)

/** The ExtendedData written for an observation, in write order. Empty values are left out. */
export function observationAttributes(o: PhoneObservation, issue: FieldIssue | null): Record<string, string> {
  const check = issue?.checks.find((c) => c.id === o.checkId) ?? null
  const out: Record<string, string> = { obs_id: o.id }
  if (issue) {
    out.issue_id = issue.id
    out.issue_label = issue.label
  }
  if (check) {
    out.check = check.label
    out.check_id = check.id
  }
  const note = o.note.trim()
  if (o.category) out.category = o.category
  if (note) out.note = note
  out.position = o.source === 'gps' ? 'GPS' : 'Placed on map'
  if (o.accuracyM !== undefined) out.accuracy_m = String(o.accuracyM)
  if (o.photo) out.photo = `photos/${o.photo}`
  return out
}

/** The placemark name: issue, check or "note", and the UTC minute recorded. */
export function observationName(o: PhoneObservation, issue: FieldIssue | null): string {
  const check = issue?.checks.find((c) => c.id === o.checkId)
  const minute = `${o.recordedAt.slice(0, 16).replace('T', ' ')}Z`
  return [issue?.label ?? 'No pack', check?.label ?? 'note', minute].join(' ')
}

/**
 * The texts the designer's reader will hand `namedCheck` for this observation: its attributes, its
 * name and its note (the `note` attribute; no description is written).
 */
export function observationTexts(o: PhoneObservation, issue: FieldIssue | null) {
  const attributes = observationAttributes(o, issue)
  return { attributes, name: observationName(o, issue), note: attributes.note ?? '' }
}

export interface ExportInput {
  observations: readonly PhoneObservation[]
  issues: readonly FieldIssue[]
  /** ISO instant written in the document's description only. */
  exportedAt: string
}

/** The observations KML. */
export function observationsKml({ observations, issues, exportedAt }: ExportInput): string {
  const byId = new Map(issues.map((i) => [i.id, i]))
  const marks = observations
    .map((o) => {
      const issue = (o.issueId && byId.get(o.issueId)) || null
      const data = Object.entries(observationAttributes(o, issue))
        .map(([k, v]) => `<Data name="${xml(k)}"><value>${xml(v)}</value></Data>`)
        .join('')
      return (
        `<Placemark id="${fieldPlacemarkId(o.id)}"><name>${xml(observationName(o, issue))}</name>` +
        `<TimeStamp><when>${xml(o.recordedAt)}</when></TimeStamp><styleUrl>#observation</styleUrl>` +
        `<ExtendedData>${data}</ExtendedData>` +
        `<Point><coordinates>${o.coordinate[0]},${o.coordinate[1]}</coordinates></Point></Placemark>`
      )
    })
    .join('\n')
  const labels = [...new Set(observations.map((o) => (o.issueId && byId.get(o.issueId)?.label) || null))]
    .filter(Boolean)
    .join(', ')
  const style = '<Style id="observation"><IconStyle><color>ff2f8cff</color><scale>1</scale></IconStyle></Style>'
  return (
    `<?xml version="1.0" encoding="UTF-8"?>\n<kml xmlns="http://www.opengis.net/kml/2.2"><Document>` +
    `<name>${xml(`Field observations${labels ? ` · ${labels}` : ''}`)}</name>` +
    `<description>${xml(`Recorded with PGMaps Field. ${observations.length} observation${observations.length === 1 ? '' : 's'}, exported ${exportedAt}. Import in the road designer: Review → Field review → Import observations.`)}</description>` +
    `${style}<Folder><name>Observations</name>\n${marks}\n</Folder></Document></kml>\n`
  )
}

/** A file name for an export: the issues it holds and the UTC day. */
export function exportFileName(observations: readonly PhoneObservation[], issues: readonly FieldIssue[], at: Date) {
  const labels = [...new Set(observations.map((o) => issues.find((i) => i.id === o.issueId)?.label).filter(Boolean))]
  const day = at.toISOString().slice(0, 10)
  return `field-observations-${labels.length ? labels.join('-') : 'no-pack'}-${day}`.replace(/[^A-Za-z0-9._-]/g, '_')
}

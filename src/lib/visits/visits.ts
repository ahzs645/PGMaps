/**
 * Visits made with a PGMaps Field form, and the list they are kept in. A visit is added as "waiting" and
 * changes a map only once someone has read it and set it to "accepted". Nothing is taken out of a list:
 * a mistake is corrected by a later visit.
 */
export type Decision = 'waiting' | 'accepted' | 'rejected'
export type Answers = Record<string, string | number | boolean>
export type Visit = {
  id: string
  /** The form and its version, such as kerb_visit@1. */
  form: string
  at: string
  point: [number, number]
  answers: Answers
  decision: Decision
  /** Why, in the reviewer's words. */
  note?: string
}

/** The visits made with one form in a file shared from Field. Photos and other notes are left out. */
export function readVisits(notes: GeoJSON.FeatureCollection, formId: string): Visit[] {
  return notes.features.flatMap((feature): Visit[] => {
    const { id, at, submission } = feature.properties ?? {}
    if (feature.geometry?.type !== 'Point' || submission?.form?.id !== formId) return []
    const [lon, lat] = feature.geometry.coordinates
    return [
      {
        id: String(feature.id ?? id),
        form: `${formId}@${submission.form.version}`,
        at: String(at),
        point: [lon, lat],
        answers: submission.answers,
        decision: 'waiting',
      },
    ]
  })
}

/** Adds visits a list does not have yet to its end. */
export function addVisits(list: Visit[], more: Visit[]) {
  const known = new Set(list.map(({ id }) => id))
  return [...list, ...more.filter(({ id }) => !known.has(id))]
}

/** The visits a map may use, oldest first. */
export const accepted = (list: Visit[]) =>
  list.filter(({ decision }) => decision === 'accepted').sort((a, b) => a.at.localeCompare(b.at))

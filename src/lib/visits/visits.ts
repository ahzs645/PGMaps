/**
 * Visits made with a PGMaps Field form, and the list they are kept in. A visit is added as "waiting" and
 * changes a map only once someone has read it and set it to "accepted". Nothing is taken out of a list:
 * a mistake is corrected by a later visit.
 */
export type Decision = 'waiting' | 'accepted' | 'rejected'
export type Answers = Record<string, string | number | boolean>
export type Visit = {
  id: string
  /** The form and its version, such as curb_visit@1. */
  form: string
  at: string
  point: [number, number]
  answers: Answers
  decision: Decision
  /** Why, in the reviewer's words. */
  note?: string
}

/** The curb form was first given out as kerb_visit. Its answers read as the curb form's. */
function withCurb({ form, answers: { kerb, ...answers } }: { form: { version: number }; answers: Answers }) {
  return { form: { ...form, id: 'curb_visit' }, answers: { ...answers, curb: kerb } }
}

/** The visits made with one form in a file shared from Field. Photos and other notes are left out. */
export function readVisits(notes: GeoJSON.FeatureCollection, formId: string): Visit[] {
  return notes.features.flatMap((feature): Visit[] => {
    const { id, at, submission: made } = feature.properties ?? {}
    const submission = made?.form?.id === 'kerb_visit' ? withCurb(made) : made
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

/** The forms whose visits a map uses, and the list each one's are kept in. */
export const VISIT_LISTS: Record<string, string> = {
  curb_visit: 'scripts/sidewalks/visits/prince-george.json',
  tree_visit: 'scripts/trees/visits/prince-george.json',
}

/** The visits in a file: one shared from Field, or a list already kept. */
export function openVisits(text: string): Visit[] {
  const file = JSON.parse(text) as Visit[] | GeoJSON.FeatureCollection
  if (Array.isArray(file)) {
    if (!file.every(({ id, form, point, decision }) => id && form && point && decision))
      throw new Error('This is not a list of visits')
    return file
  }
  if (file?.type !== 'FeatureCollection') throw new Error('This is not a file of notes')
  return Object.keys(VISIT_LISTS).flatMap((form) => readVisits(file, form))
}

/** Adds visits a list does not have yet to its end. */
export function addVisits(list: Visit[], more: Visit[]) {
  const known = new Set(list.map(({ id }) => id))
  return [...list, ...more.filter(({ id }) => !known.has(id))]
}

/** The visits a map may use, oldest first. */
export const accepted = (list: Visit[]) =>
  list.filter(({ decision }) => decision === 'accepted').sort((a, b) => a.at.localeCompare(b.at))

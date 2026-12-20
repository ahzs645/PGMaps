// "Save to library" from Field's own work: a placed point or GPS note, and a line, area or track.
import { itemFromFieldNote } from '@/lib/library/files'
import type { FieldNote } from '@/lib/fieldNotes/notebook'
import type { PhoneObservation } from '../observations/model'
import { surveyId, type Survey } from '../field/survey'
import { fieldLibrary } from './fieldLibrary'

const source = { name: 'PGMaps Field' }

/** A point: a `note` when it has text, a `waypoint` when it is only a place. */
export function observationItem(o: PhoneObservation) {
  const note: FieldNote = {
    id: o.id,
    at: o.recordedAt,
    kind: 'point',
    points: [[o.coordinate[0], o.coordinate[1]]],
    note: o.note,
    ...(o.title ? { title: o.title } : {}),
    ...(o.category ? { category: o.category } : {}),
    ...(o.color ? { color: o.color } : {}),
  }
  return itemFromFieldNote(note, { pointKind: o.note.trim() ? 'note' : 'waypoint', source })
}

/** A drawn line is a route, a polygon an area, a recorded GPS track a track with its heights. */
export function surveyItem(s: Survey) {
  const note: FieldNote = {
    id: surveyId(s),
    at: s.at,
    kind: s.kind,
    points: s.points,
    note: s.note ?? '',
    ...(s.title ? { title: s.title } : {}),
    ...(s.category ? { category: s.category } : {}),
    ...(s.color ? { color: s.color } : {}),
    ...(s.fixes ? { fixes: s.fixes } : {}),
  }
  return itemFromFieldNote(note, { source })
}

/** Saves one item (an equal one already kept is reused) and says which. */
export async function saveToLibrary(item: PhoneObservation | Survey): Promise<string> {
  const input = 'kind' in item ? surveyItem(item) : observationItem(item)
  const [result] = await fieldLibrary().save([input], { dedupe: true })
  return result.existing ? 'Already in your library.' : 'Saved to your library.'
}

import type { Attachment } from '@/lib/fieldNotes/markup'
import type { FieldNote } from '@/lib/fieldNotes/notebook'
import { surveyId, type Survey } from './survey'
import type { PhoneObservation } from '../observations/model'
import { FIELD_REVIEW_LIMITS } from '../shared/roadDesigner'
import type { AppState } from '../storage/state'

export function entries(state: AppState) {
  const items = new Map<string, { note: FieldNote; photo?: string; morePhotos?: Attachment<'photo'>[] }>()
  for (const o of state.observations) {
    const { id, category, title, caption, ink, source, accuracyM, note, submission, color } = o
    items.set(id, {
      note: {
        id,
        kind: 'point',
        at: o.recordedAt,
        points: [[o.coordinate[0], o.coordinate[1]]],
        note,
        category,
        title,
        caption,
        capture: o.capture,
        alignment: o.alignment,
        ink,
        source,
        submission,
        color,
        accuracyM,
      },
      photo: o.photo,
      morePhotos: o.morePhotos,
    })
  }
  for (const s of state.surveys ?? []) {
    const id = surveyId(s)
    const { kind, at, points, category, title, caption, ink, submission, color, arrow } = s
    items.set(id, {
      note: {
        kind,
        at,
        points,
        sketch: s.sketch,
        fixes: s.fixes,
        category,
        title,
        caption,
        capture: s.capture,
        alignment: s.alignment,
        ink,
        submission,
        color,
        arrow,
        id,
        note: s.note ?? '',
      },
      photo: s.photo,
      morePhotos: s.morePhotos,
    })
  }
  return items
}

/** Never trust imported issue links or local filenames. Keep the original check when a note returns. */
export function applyNotes(state: AppState, incoming: FieldNote[], photos: Map<string, string>): AppState {
  const existing = entries(state)
  const oldPoints = new Map(state.observations.map((o) => [o.id, o]))
  const ids = new Set(incoming.map((n) => n.id))
  const observations = state.observations.filter((o) => !ids.has(o.id))
  const shapes: Survey[] = []
  for (const n of incoming) {
    const prev = existing.get(n.id)
    if (prev && prev.note.kind !== n.kind) throw Error('A saved item with the same ID has a different shape.')
    const { id, category, title, caption, ink, note, points, at, kind } = n
    const photo = photos.get(id)
    if (n.image && !photo) throw Error('A photo could not be stored.')
    const morePhotos = n.morePhotos?.map(({ caption, ink, capture, alignment }, i) => {
      const extra = photos.get(id + ':' + i)
      if (!extra) throw Error('A photo could not be stored.')
      return { photo: extra, caption, ink, capture, alignment }
    })
    const details = {
      id,
      category,
      title,
      caption,
      ink,
      note,
      photo,
      capture: n.capture,
      alignment: n.alignment,
      morePhotos,
      submission: n.submission,
      color: n.color,
      sketch: n.sketch,
      arrow: n.arrow,
    }
    if (kind === 'point') {
      const old = oldPoints.get(id)
      const point: PhoneObservation = {
        ...details,
        coordinate: points[0],
        recordedAt: at,
        source: n.source ?? 'map',
        accuracyM: n.accuracyM,
        issueId: old?.issueId ?? null,
        checkId: old?.checkId ?? null,
      }
      observations.push(point)
    } else {
      // Field-note files do not carry a track's activity yet; keep the one this phone recorded.
      const activity = kind === 'track' ? state.surveys?.find((s) => surveyId(s) === id)?.activity : undefined
      shapes.push({ ...details, points, at, kind, fixes: n.fixes, ...(activity ? { activity } : {}) })
    }
  }
  if (observations.length > FIELD_REVIEW_LIMITS.observations)
    throw Error('Too many points. Export and clear some first.')
  return { ...state, observations, surveys: [...shapes, ...(state.surveys ?? []).filter((s) => !ids.has(surveyId(s)))] }
}

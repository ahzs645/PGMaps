/**
 * What a person says is wrong with a photo's match: that it needs correction, a comment, and notes drawn on the picture.
 * It is kept in the photo's own record, so whoever makes the corrections, a person or an AI agent, reads it there, does
 * the work and answers in the same place (`docs/indoor-maps.md`, **Corrections**). No DOM.
 */
import { MAP_NOTE_COLORS, MAX_NOTE_TEXT, type MapNote, type MapNoteKind } from '@/lib/fieldNotes/mapNotes'
import type { LibraryPhoto, PhotoCamera } from './library'

export const fixStates = {
  open: 'Needs correction',
  look: 'Changed, please look',
  done: 'Corrected',
} as const
export type FixState = keyof typeof fixStates
export const fixColours: Record<FixState, string> = { open: '#e11d48', look: '#d97706', done: '#16a34a' }
/** What is wrong. Told apart because the camera is put right in the record, and the model in the campus data. */
export const fixAbouts = {
  unsure: 'Not sure',
  camera: 'The photo’s point of view',
  model: 'The model of the campus',
} as const
export type FixAbout = keyof typeof fixAbouts

/** A place in the picture, shares from its left and top. */
export type Share = [number, number]
/** Longitude, latitude and metres above the sea, in the model of the photo's floor. */
export type SpotRow = [number, number, number]

export interface PhotoNote extends Pick<MapNote, 'id' | 'kind' | 'text' | 'color' | 'arrow' | 'createdAt'> {
  points: Share[]
  /** Which of the two pictures it was drawn on. Both have one frame, so it is at the same place in each. */
  on?: 'photo' | 'model'
  /** Where each point is on the model, from `camera`, the one the photo had then. None in the sky. */
  spots?: (SpotRow | null)[]
  camera?: PhotoCamera
}

export interface PhotoFix {
  state: FixState
  about: FixAbout
  /** The person's comment. */
  text?: string
  /** What was done about it, by whoever did. */
  answer?: string
  /** ISO time it was asked for. */
  asked: string
  notes?: PhotoNote[]
}

export const MAX_PHOTO_NOTES = 60
/** A note's points, after a stroke is thinned. */
export const MAX_POINTS = 200
const FEWEST: Record<MapNoteKind, number> = { sketch: 2, pin: 1, line: 2, area: 3 }

const finite = (value: unknown): value is number => typeof value === 'number' && Number.isFinite(value)
const text = (value: unknown, most: number) =>
  typeof value === 'string' && value.trim() ? value.slice(0, most) : undefined
const oneOf = <K extends string>(names: Record<K, unknown>, value: unknown) =>
  (Object.keys(names) as K[]).find((key) => key === value)
const row = (value: unknown, length: number): value is number[] =>
  Array.isArray(value) && value.length === length && value.every(finite)
const share = (value: number) => Number(Math.min(1, Math.max(0, value)).toFixed(4))
export const shareOf = ([x, y]: Readonly<Share>): Share => [share(x), share(y)]

const CAMERA = ['lng', 'lat', 'altitudeMeters', 'bearing', 'pitch', 'roll', 'hfov'] as const
function readCamera(raw: unknown): PhotoCamera | undefined {
  const value = raw as Record<string, unknown> | null | undefined
  if (!value || typeof value !== 'object' || !CAMERA.every((key) => finite(value[key]))) return
  const camera = Object.fromEntries(CAMERA.map((key) => [key, value[key]])) as unknown as PhotoCamera
  for (const key of ['shiftX', 'shiftY'] as const) if (finite(value[key])) camera[key] = value[key]
  return camera
}

function readNote(raw: unknown): PhotoNote | undefined {
  const value = raw as Record<string, unknown> | null | undefined
  if (!value || typeof value !== 'object' || !Array.isArray(value.points)) return
  const kind = oneOf(FEWEST, value.kind)
  const points = value.points.filter((point): point is Share => row(point, 2)).slice(0, MAX_POINTS)
  const id = text(value.id, 64)
  if (!kind || !id || points.length !== value.points.length || points.length < FEWEST[kind]) return
  const spots =
    Array.isArray(value.spots) && value.spots.length === points.length
      ? value.spots.map((spot) => (row(spot, 3) ? (spot as SpotRow) : null))
      : undefined
  const camera = spots && readCamera(value.camera)
  return {
    id,
    kind,
    points: points.map(shareOf),
    text: text(value.text, MAX_NOTE_TEXT) ?? '',
    color: MAP_NOTE_COLORS.find((color) => color === value.color) ?? MAP_NOTE_COLORS[0],
    createdAt: text(value.createdAt, 40) ?? '',
    ...(kind === 'line' && value.arrow === true && { arrow: true }),
    ...((value.on === 'photo' || value.on === 'model') && { on: value.on }),
    ...(camera && { spots, camera }),
  }
}

/** A correction from a file. Nothing when it does not read. */
export function readFix(raw: unknown): PhotoFix | undefined {
  const value = raw as Record<string, unknown> | null | undefined
  if (!value || typeof value !== 'object') return
  const state = oneOf(fixStates, value.state)
  if (!state) return
  const [comment, answer] = [text(value.text, 4000), text(value.answer, 4000)]
  const notes = Array.isArray(value.notes)
    ? value.notes.flatMap((note) => readNote(note) ?? []).slice(0, MAX_PHOTO_NOTES)
    : []
  return {
    state,
    about: oneOf(fixAbouts, value.about) ?? 'unsure',
    asked: text(value.asked, 40) ?? '',
    ...(comment && { text: comment }),
    ...(answer && { answer }),
    ...(notes.length && { notes }),
  }
}

/**
 * A photo's correction with a change. Whatever a person adds to one that was thought done opens it again: a comment or
 * a drawing on a photo always asks for something.
 */
export function changedFix(fix: PhotoFix | undefined, patch: Partial<PhotoFix>, now: string): PhotoFix {
  const asks = 'notes' in patch || 'text' in patch
  const next = { ...(fix ?? { about: 'unsure' as const, asked: now, state: 'open' as const }), ...patch }
  if (asks && !patch.state && fix && fix.state !== 'open') Object.assign(next, { state: 'open', asked: now })
  if (!next.notes?.length) delete next.notes
  if (!next.text?.trim()) delete next.text
  return next
}

/** The photos with a correction, those that wait longest first, and what is to be looked at before what is to be done. */
export function photosToFix(photos: readonly LibraryPhoto[], state: '' | 'left' | FixState = 'left') {
  const order: FixState[] = ['look', 'open', 'done']
  return photos
    .filter(({ fix }) => fix && (state === 'left' ? fix.state !== 'done' : !state || fix.state === state))
    .sort(
      (a, b) => order.indexOf(a.fix!.state) - order.indexOf(b.fix!.state) || a.fix!.asked.localeCompare(b.fix!.asked),
    )
}

/** What a correction says in a line: its comment, else the words of its notes. */
export function fixLine({ text, notes = [] }: PhotoFix): string {
  const said =
    text?.trim() ||
    notes
      .map((note) => note.text.trim())
      .filter(Boolean)
      .join(' · ')
  return (
    said || (notes.length ? `${notes.length} ${notes.length === 1 ? 'note' : 'notes'} on the picture` : 'No comment')
  )
}

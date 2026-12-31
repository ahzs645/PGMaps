/**
 * What a person says is wrong with a photo's match: that it needs correction, comments, and notes drawn on the picture.
 * It is kept in the photo's own record, so whoever makes the corrections, a person or an AI agent, reads it there, does
 * the work and answers in the same talk (`docs/indoor-maps.md`, **Corrections**). No DOM.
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

/** Who says something. `page` is what the page writes by itself, of a photo it placed or could not place. */
export const speakers = { person: 'Person', agent: 'AI agent', page: 'PGMaps' } as const
export type Speaker = keyof typeof speakers

export interface FixComment {
  id: string
  by: Speaker
  /** What they call themselves. */
  name?: string
  text: string
  /** ISO time it was said. */
  at: string
  /** ISO time it was last changed. Of two copies of a comment the later one counts. */
  edited?: string
  /** The note on the picture it is about. Without one it is about the whole photo. */
  note?: string
  /** The camera was moved with it: from where, if it had one, and to where. */
  moved?: { from?: PhotoCamera; to: PhotoCamera }
  /** It was taken away. Its place is kept, or another device that still has it would bring it back. */
  gone?: true
}

export interface PhotoFix {
  state: FixState
  about: FixAbout
  /** The talk about it, by whoever takes part. */
  comments?: FixComment[]
  /** What was asked and what was done, in records from before there were comments. Read with `talkOf`; not written. */
  text?: string
  answer?: string
  /** ISO time it was asked for. */
  asked: string
  notes?: PhotoNote[]
}

export const MAX_PHOTO_NOTES = 60
export const MAX_COMMENTS = 400
export const MAX_COMMENT_TEXT = 4000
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

function readComment(raw: unknown): FixComment | undefined {
  const value = raw as Record<string, unknown> | null | undefined
  if (!value || typeof value !== 'object') return
  const [id, by, said] = [text(value.id, 64), oneOf(speakers, value.by), text(value.text, MAX_COMMENT_TEXT)]
  const gone = value.gone === true
  if (!id || !by || (!said && !gone)) return
  const move = value.moved as Record<string, unknown> | null | undefined
  const [from, to] = [readCamera(move?.from), readCamera(move?.to)]
  const [name, edited, note] = [text(value.name, 80), text(value.edited, 40), text(value.note, 64)]
  return {
    id,
    by,
    ...(name && { name }),
    text: gone ? '' : said!,
    at: text(value.at, 40) ?? '',
    ...(edited && { edited }),
    ...(note && { note }),
    ...(to && { moved: { ...(from && { from }), to } }),
    ...(gone && { gone }),
  }
}

/** A correction from a file. Nothing when it does not read. */
export function readFix(raw: unknown): PhotoFix | undefined {
  const value = raw as Record<string, unknown> | null | undefined
  if (!value || typeof value !== 'object') return
  const state = oneOf(fixStates, value.state)
  if (!state) return
  const [comment, answer] = [text(value.text, MAX_COMMENT_TEXT), text(value.answer, MAX_COMMENT_TEXT)]
  const comments = Array.isArray(value.comments)
    ? value.comments.flatMap((one) => readComment(one) ?? []).slice(-MAX_COMMENTS)
    : []
  const notes = Array.isArray(value.notes)
    ? value.notes.flatMap((note) => readNote(note) ?? []).slice(0, MAX_PHOTO_NOTES)
    : []
  return {
    state,
    about: oneOf(fixAbouts, value.about) ?? 'unsure',
    asked: text(value.asked, 40) ?? '',
    ...(comments.length && { comments }),
    ...(comment && { text: comment }),
    ...(answer && { answer }),
    ...(notes.length && { notes }),
  }
}

/** What the page wrote by itself before its words had a speaker of their own. */
const BY_ITSELF = /by itself/
/** The words of a record from before there were comments. Their ids are always these, so a changed one replaces them. */
function earlier({ text, answer, asked, comments = [] }: PhotoFix): FixComment[] {
  // They came before all others. A correction that is opened again has a later `asked`.
  const at = comments.reduce((first, one) => (one.at < first ? one.at : first), asked)
  const old = (id: string, words: string | undefined, by: Speaker): FixComment[] =>
    words?.trim() ? [{ id, by: BY_ITSELF.test(words) ? 'page' : by, text: words, at }] : []
  return [...old('asked', text, 'person'), ...old('answer', answer, 'agent')]
}
/** All that is kept of the talk, the oldest first, with what was taken away. */
function allOf(fix: PhotoFix): FixComment[] {
  const own = fix.comments ?? []
  return [...earlier(fix).filter(({ id }) => !own.some((one) => one.id === id)), ...own].sort((a, b) =>
    a.at.localeCompare(b.at),
  )
}
/** The talk about a photo, the oldest first: all of it, that about one of its notes, or with `null` that about none. */
export function talkOf(fix: PhotoFix, about?: string | null): FixComment[] {
  const notes = new Set(fix.notes?.map(({ id }) => id))
  return allOf(fix).filter(
    ({ gone, note }) =>
      !gone && (!note || notes.has(note)) && (about === undefined || (about === null ? !note : note === about)),
  )
}

/** A photo's correction with a change. A drawing on a photo always asks for something, so it opens a settled one. */
export function changedFix(fix: PhotoFix | undefined, patch: Partial<PhotoFix>, now: string): PhotoFix {
  const next = { ...(fix ?? { about: 'unsure' as const, asked: now, state: 'open' as const }), ...patch }
  if ('notes' in patch) {
    if (!patch.state && fix && fix.state !== 'open') Object.assign(next, { state: 'open', asked: now })
    // What was said of a note goes with it.
    const left = new Set(next.notes?.map(({ id }) => id))
    if (next.comments?.some(({ note, gone }) => note && !gone && !left.has(note)))
      next.comments = next.comments.map((one) => (one.note && !one.gone && !left.has(one.note) ? taken(one, now) : one))
  }
  if (!next.notes?.length) delete next.notes
  if (!next.comments?.length) delete next.comments
  return next
}
/** Whether a correction is there for one note alone: it came with it and says nothing else, so it goes with it too. */
export const onlyOf = (fix: PhotoFix, note: PhotoNote) =>
  fix.state === 'open' &&
  fix.notes?.length === 1 &&
  fix.notes[0].id === note.id &&
  !talkOf(fix, null).length &&
  Math.abs(Date.parse(fix.asked) - Date.parse(note.createdAt)) < 1000
const taken = (comment: FixComment, now: string): FixComment => ({ ...comment, text: '', edited: now, gone: true })

/**
 * A photo's correction with something said. What a person says of one that was thought done opens it again. What an
 * agent says changes nothing by itself: it tells the state it leaves the photo in.
 */
export function saidIn(fix: PhotoFix | undefined, said: Omit<FixComment, 'at' | 'edited' | 'gone'>, now: string) {
  const words = said.text.trim().slice(0, MAX_COMMENT_TEXT)
  if (!words) return fix
  const opens = said.by === 'person' && fix && fix.state !== 'open'
  return changedFix(
    fix,
    {
      comments: [...(fix?.comments ?? []), { ...said, text: words, at: now }].slice(-MAX_COMMENTS),
      ...(opens && { state: 'open', asked: now }),
    },
    now,
  )
}
/** A comment with other words. Without any it is taken away. */
export function resaidIn(fix: PhotoFix, id: string, words: string, now: string): PhotoFix {
  const was = allOf(fix).find((one) => one.id === id)
  if (!was) return fix
  const text = words.trim().slice(0, MAX_COMMENT_TEXT)
  const is = text ? { ...was, text, edited: now } : taken(was, now)
  const comments = fix.comments ?? []
  return {
    ...fix,
    comments: comments.some((one) => one.id === id) ? comments.map((one) => (one.id === id ? is : one)) : [...comments, is], // prettier-ignore
  }
}

/** Whose turn it is. One that is open waits for the person once an agent had the last word: it asked something. */
export function waitsFor(fix: PhotoFix): 'person' | 'agent' | undefined {
  if (fix.state === 'done') return
  return fix.state === 'look' || talkOf(fix).at(-1)?.by === 'agent' ? 'person' : 'agent'
}
/** The state in words, for a list. */
export const fixStateLine = (fix: PhotoFix) =>
  fix.state === 'open' && waitsFor(fix) === 'person' ? 'Answered, waits for you' : fixStates[fix.state]

/** The photos with a correction: what a person is to look at or to answer, then what is to be done, the oldest first. */
export function photosToFix(photos: readonly LibraryPhoto[], state: '' | 'left' | FixState = 'left') {
  const order = (fix: PhotoFix) =>
    ({ person: fix.state === 'look' ? 0 : 1, agent: 2, none: 3 })[waitsFor(fix) ?? 'none']
  return photos
    .filter(({ fix }) => fix && (state === 'left' ? fix.state !== 'done' : !state || fix.state === state))
    .sort((a, b) => order(a.fix!) - order(b.fix!) || a.fix!.asked.localeCompare(b.fix!.asked))
}

/** What a correction says in a line: the last word in its talk, else those of its notes. */
export function fixLine(fix: PhotoFix): string {
  const notes = fix.notes ?? []
  const said =
    talkOf(fix).at(-1)?.text.trim() ||
    notes
      .map((note) => note.text.trim())
      .filter(Boolean)
      .join(' · ')
  return (
    said || (notes.length ? `${notes.length} ${notes.length === 1 ? 'note' : 'notes'} on the picture` : 'No comment')
  )
}

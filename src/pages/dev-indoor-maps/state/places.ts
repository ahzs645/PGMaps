import * as Clock from 'effect/Clock'
import * as Effect from 'effect/Effect'
import { AsyncResult, Atom } from 'effect/reactivity'
import { toolRuntime } from '@/lib/state/runtime'
import { DataFiles, Fetch } from '@/lib/state/services'
import type { Floor } from '../campus'
import marksUrl from '../campus-marks.json?url'
import { onFloor, readMarks, type CampusMark } from '../campusMarks'
import { facilityPlace } from '../facilityRoutes'
import { venueOf, type Storey } from '../mapFloors'
import {
  changeMarks,
  markChanges,
  ontoMarks,
  onTriangles,
  placeProblems,
  redoMarks,
  startMarks,
  undoMarks,
  type MarkChange,
  type MarkHistory,
  type Marks,
  type PlaceProblem,
} from '../marksDraft'
import { CAMPUS_ZONE } from '../openHours'
import { campusAtom, floorAtom, interiorAtom, marksAtom } from './web'

const failed = (error: unknown) => (error instanceof Error ? error : new Error('The places could not be opened.'))
type SavedPlaces = { hash: string; marks: Marks }

const readPlacesAtom = toolRuntime
  .atom(
    Effect.gen(function* () {
      const files = yield* DataFiles
      return yield* Effect.tryPromise({
        try: async (signal): Promise<SavedPlaces> => {
          const bytes = await files.bytes(marksUrl, signal)
          const marks = readMarks(JSON.parse(new TextDecoder().decode(bytes)))
          const hash = new Uint8Array(await crypto.subtle.digest('SHA-256', bytes as Uint8Array<ArrayBuffer>))
          return { hash: Array.from(hash, (b) => b.toString(16).padStart(2, '0')).join(''), marks }
        },
        catch: failed,
      })
    }),
  )
  .pipe(Atom.keepAlive, Atom.withLabel('indoor-maps:places-read'))
/** The file as this page last saved it. */
const savedPlacesAtom = Atom.make<SavedPlaces | undefined>(undefined).pipe(
  Atom.keepAlive,
  Atom.withLabel('indoor-maps:places-saved'),
)

const key = 'pgmaps-indoor-places'
/** `was` is the project's file that the changes were made to. */
type Kept = { was: Marks; history: MarkHistory }
const same = (a: Marks, b: Marks) => !markChanges(a, b).length
/**
 * A draft may hold a name that is still being typed, which the file may not. Anything else has to read
 * as the file does.
 */
function readDraft(value: unknown): Marks {
  if (!Array.isArray(value)) throw Error()
  const named = value.map((mark: CampusMark) => (mark?.name?.trim() === '' ? { ...mark, name: 'Place' } : mark))
  readMarks({ format: 'campus-marks', version: 1, marks: named })
  return value as Marks
}
/** The changes as this browser keeps them. */
const keptPlacesAtom = Atom.writable(
  (): { kept?: Kept; saved: boolean } => {
    try {
      const stored = localStorage.getItem(key)
      if (!stored) return { saved: true }
      const { was, now } = JSON.parse(stored) as { was?: unknown; now?: unknown }
      return { kept: { was: readDraft(was), history: startMarks(readDraft(now)) }, saved: true }
    } catch {
      return { saved: false }
    }
  },
  (ctx, kept: Kept) => {
    let saved = true
    try {
      const { was, history } = kept
      if (same(was, history.now)) localStorage.removeItem(key)
      else localStorage.setItem(key, JSON.stringify({ was, now: history.now }))
    } catch {
      saved = false
    }
    ctx.setSelf({ kept, saved })
  },
).pipe(Atom.keepAlive, Atom.withLabel('indoor-maps:place-changes'))

export type PlaceEditing = {
  marks: Marks
  /** The project's own. */
  file: Marks
  hash: string
  history: MarkHistory
  kept: boolean
  /** The project's file is newer than the changes. These places were changed in both. */
  both?: string[]
}
export type PlaceAct =
  | 'undo'
  | 'redo'
  /** Ends a run of typing or nudges, so the next is a step of its own. */
  | 'settle'
  /** Goes on from the newer project file. */
  | 'accept'
  | { edit: (marks: Marks) => Marks; field?: string }

/** The campus marks with this browser's changes. */
export const placesAtom = Atom.writable(
  (get): AsyncResult.AsyncResult<PlaceEditing, Error> => {
    const saved = get(savedPlacesAtom)
    const { kept, saved: keeps } = get(keptPlacesAtom)
    return AsyncResult.map(get(readPlacesAtom), (read) => {
      const { hash, marks: file } = saved ?? read
      const desk = { file, hash, kept: keeps }
      if (!kept) return { ...desk, marks: file, history: startMarks(file) }
      if (same(kept.was, file)) return { ...desk, marks: kept.history.now, history: kept.history }
      // Steps made to an older file cannot be taken on this one.
      const { marks, both } = ontoMarks(kept.was, kept.history.now, file)
      return { ...desk, marks, both, history: startMarks(marks) }
    })
  },
  (ctx, act: PlaceAct) => {
    const result = ctx.get(placesAtom)
    if (!AsyncResult.isSuccess(result)) return
    const { history, file: was, both } = result.value
    const keep = (next: MarkHistory) => ctx.set(keptPlacesAtom, { was, history: next })
    if (act === 'undo') keep(undoMarks(history))
    else if (act === 'redo') keep(redoMarks(history))
    else if (act === 'accept') keep(history)
    else if (act === 'settle') {
      if (history.field && !both) keep({ ...history, field: undefined })
    } else {
      const next = changeMarks(history, act.edit(history.now), act.field)
      if (next !== history) keep(next)
    }
  },
).pipe(Atom.keepAlive, Atom.withLabel('indoor-maps:places'))

export type PlacePreview = {
  changes: MarkChange[]
  problems: PlaceProblem[]
}
export const placePreviewAtom = toolRuntime
  .atom((get) =>
    Effect.gen(function* () {
      const [{ marks, file }, { directory, modelRooms, network }] = yield* Effect.all([
        get.result(placesAtom),
        get.result(campusAtom),
      ])
      const now = new Date(yield* Clock.currentTimeMillis)
      const today = now.toLocaleDateString('en-CA', { timeZone: CAMPUS_ZONE })
      const hasRoom = (room: string, mark: CampusMark) =>
        onFloor(mark) &&
        (venueOf(mark.floor) === 'main'
          ? !!directory.pick(room, mark.floor as Floor) ||
            modelRooms.some((r) => r.number === room && r.floor === mark.floor)
          : facilityPlace(network, room)?.level === mark.floor)
      // Only the floors with marks are read, and each answers once it is here.
      const surfaces = new Map<Storey, Surface | undefined>()
      const covers = (mark: CampusMark) => {
        if (!onFloor(mark)) return true
        if (!surfaces.has(mark.floor)) surfaces.set(mark.floor, surfaceOf(get, mark.floor))
        return surfaces.get(mark.floor)?.(mark.at)
      }
      const preview: PlacePreview = {
        changes: markChanges(file, marks),
        problems: placeProblems(marks, { hasRoom, covers, today }),
      }
      return preview
    }),
  )
  .pipe(Atom.withLabel('indoor-maps:place-preview'))

type Surface = (at: CampusMark['at']) => boolean
const known = new WeakMap<object, Map<string, boolean>>()
function surfaceOf(get: Atom.AtomContext, storey: Storey): Surface | undefined {
  let drawing: object
  let on: Surface
  if (venueOf(storey) === 'main') {
    const floor = get(floorAtom(storey as Floor))
    if (!AsyncResult.isSuccess(floor)) return undefined
    const { positions, indices, details } = (drawing = floor.value) as typeof floor.value
    on = (at) =>
      onTriangles(at, positions, indices) ||
      (!!details?.mesh && onTriangles(at, details.mesh.positions, details.mesh.indices))
  } else {
    const interiors = get(interiorAtom)
    const floor =
      AsyncResult.isSuccess(interiors) &&
      interiors.value.buildings.flatMap((b) => b.floors).find((f) => f.id === storey)
    if (!floor) return undefined
    drawing = floor
    on = (at) => floor.regions.some((region) => onTriangles(at, region.positions)) || onTriangles(at, floor.stairs)
  }
  // A drawing has some hundred thousand triangles, and most marks stay where they were.
  let answers = known.get(drawing)
  if (!answers) known.set(drawing, (answers = new Map()))
  const seen = answers
  return (at) => {
    const spot = at.join(' ')
    let answer = seen.get(spot)
    if (answer === undefined) seen.set(spot, (answer = on(at)))
    return answer
  }
}

/** Writes the project's own file. Only the local dev server can. */
export const savePlacesAtom = toolRuntime
  .fn(({ hash, marks }: SavedPlaces, get) =>
    Effect.gen(function* () {
      const { fetch } = yield* Fetch
      const files = yield* DataFiles
      const saved = yield* Effect.tryPromise({
        try: async (signal): Promise<SavedPlaces | undefined> => {
          if (!import.meta.env.DEV) throw Error('Only the local dev server can save to the project.')
          const reply = await fetch(files.url('/__dev_indoor_marks'), {
            method: 'PUT',
            headers: { 'Content-Type': 'application/json' },
            body: JSON.stringify({ hash, marks }),
            signal,
          })
          if (reply.status === 409) return undefined
          const answer = (await reply.json().catch(() => ({}))) as Partial<SavedPlaces> & { error?: string }
          if (!reply.ok || !answer.hash || !answer.marks) throw Error(answer.error || 'The project was not saved.')
          return { hash: answer.hash, marks: answer.marks }
        },
        catch: failed,
      })
      get.set(savedPlacesAtom, saved)
      if (!saved) {
        get.refresh(readPlacesAtom)
        return 'stale' as const
      }
      // Steps back stay possible, and so do changes made while it was being saved.
      const { kept } = get(keptPlacesAtom)
      if (kept) get.set(keptPlacesAtom, { was: saved.marks, history: kept.history })
      get.refresh(marksAtom)
      return 'saved' as const
    }),
  )
  .pipe(Atom.withLabel('indoor-maps:save-places'))

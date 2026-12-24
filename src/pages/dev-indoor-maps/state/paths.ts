import * as Effect from 'effect/Effect'
import * as Option from 'effect/Option'
import { AsyncResult, Atom } from 'effect/reactivity'
import { toolRuntime } from '@/lib/state/runtime'
import { DataFiles, Fetch } from '@/lib/state/services'
import approachesUrl from '../approaches.json?url'
import type { CampusPaths } from '../campusPaths'
import campusPathsUrl from '../campus-paths.json?url'
import { differentDoors, doorProblems } from '../doorDraft'
import type { ApproachPacket } from '../entrances'
import editsUrl from '../path-edits.json?url'
import { readRoads, type SnowEnd } from '../snow'
import { differentSnow } from '../snowDraft'
import {
  changePaths,
  cutOff,
  differentPaths,
  heldPlaces,
  ontoPaths,
  pathProblems,
  redoPaths,
  startPaths,
  undoPaths,
  type PathDesk,
  type PathHistory,
  type Spot,
} from '../pathDraft'
import { formatEdits, readEdits, type PathEdits } from '../pathEditsFile'
import trailsUrl from '../trails.json?url'
import roadsUrl from '../unbc-roads.geojson?url'
import { createWalking, type TrailPacket, type Walking, type XY } from '../walking'
import { campusAtom } from './web'

const failed = (error: unknown) => (error instanceof Error ? error : new Error('The paths could not be opened.'))
type SavedPaths = { hash: string; edits: PathEdits }

/** The reviewed paths, and the project's own changes to them. */
const readPathsAtom = toolRuntime
  .atom(
    Effect.gen(function* () {
      const files = yield* DataFiles
      return yield* Effect.tryPromise({
        try: async (signal) => {
          const [bytes, packet, paths, approaches, roads] = await Promise.all([
            files.bytes(editsUrl, signal),
            files.json<TrailPacket>(trailsUrl, signal),
            files.json<CampusPaths>(campusPathsUrl, signal),
            files.json<ApproachPacket>(approachesUrl, signal),
            files.json<GeoJSON.FeatureCollection>(roadsUrl, signal),
          ])
          const edits = readEdits(JSON.parse(new TextDecoder().decode(bytes)))
          if (!edits) throw Error('The project’s path changes could not be read.')
          const hash = new Uint8Array(await crypto.subtle.digest('SHA-256', bytes as Uint8Array<ArrayBuffer>))
          const walks = createWalking(packet, paths, approaches).reviewed
          return {
            saved: { hash: Array.from(hash, (b) => b.toString(16).padStart(2, '0')).join(''), edits } as SavedPaths,
            walks,
            held: heldPlaces(walks, approaches),
            roads: readRoads(roads),
            network: (edits: PathEdits) => createWalking(packet, paths, approaches, edits),
          }
        },
        catch: failed,
      })
    }),
  )
  .pipe(Atom.keepAlive, Atom.withLabel('indoor-maps:paths-read'))
/** The file as this page last saved it. */
const savedPathsAtom = Atom.make<SavedPaths | undefined>(undefined).pipe(
  Atom.keepAlive,
  Atom.withLabel('indoor-maps:paths-saved'),
)

const key = 'pgmaps-indoor-paths'
/** `was` is the project's file that the changes were made to. */
type Kept = { was: PathEdits; history: PathHistory }
/** The changes as this browser keeps them. */
const keptPathsAtom = Atom.writable(
  (): { kept?: Kept; saved: boolean } => {
    try {
      const stored = localStorage.getItem(key)
      if (!stored) return { saved: true }
      const { was, now } = JSON.parse(stored) as { was?: unknown; now?: unknown }
      const [before, after] = [readEdits(was), readEdits(now)]
      if (!before || !after) throw Error()
      return { kept: { was: before, history: startPaths(after) }, saved: true }
    } catch {
      return { saved: false }
    }
  },
  (ctx, kept: Kept) => {
    let saved = true
    try {
      const { was, history } = kept
      if (formatEdits(was) === formatEdits(history.now)) localStorage.removeItem(key)
      else localStorage.setItem(key, JSON.stringify({ was, now: history.now }))
    } catch {
      saved = false
    }
    ctx.setSelf({ kept, saved })
  },
).pipe(Atom.keepAlive, Atom.withLabel('indoor-maps:path-changes'))

export type PathEditing = PathDesk & {
  file: PathEdits
  hash: string
  history: PathHistory
  kept: boolean
  /** The project's file is newer than the changes. These paths were changed in both. */
  both?: string[]
}
export type PathAct =
  | 'undo'
  | 'redo'
  /** Ends a run of typing, so the next is a step of its own. */
  | 'settle'
  /** Goes on from the newer project file. */
  | 'accept'
  | { edit: (desk: PathDesk) => PathEdits; field?: string }

/** The campus paths with this browser's changes. */
export const pathsAtom = Atom.writable(
  (get): AsyncResult.AsyncResult<PathEditing, Error> => {
    const saved = get(savedPathsAtom)
    const { kept, saved: keeps } = get(keptPathsAtom)
    return AsyncResult.map(get(readPathsAtom), (read) => {
      const { hash, edits: file } = saved ?? read.saved
      const { walks, held, roads } = read
      const desk = { walks, held, roads, file, hash, kept: keeps }
      if (!kept) return { ...desk, edits: file, history: startPaths(file) }
      if (formatEdits(kept.was) === formatEdits(file))
        return { ...desk, edits: kept.history.now, history: kept.history }
      // Steps made to an older file cannot be taken on this one.
      const { edits, both } = ontoPaths(kept.was, kept.history.now, file)
      return { ...desk, edits, both, history: startPaths(edits) }
    })
  },
  (ctx, act: PathAct) => {
    const result = ctx.get(pathsAtom)
    if (!AsyncResult.isSuccess(result)) return
    const { history, file: was, both } = result.value
    const keep = (next: PathHistory) => ctx.set(keptPathsAtom, { was, history: next })
    if (act === 'undo') keep(undoPaths(history))
    else if (act === 'redo') keep(redoPaths(history))
    else if (act === 'accept') keep(history)
    else if (act === 'settle') {
      if (history.field && !both) keep({ ...history, field: undefined })
    } else {
      const next = act.edit(result.value)
      if (next !== history.now) keep(changePaths(history, next, act.field))
    }
  },
).pipe(Atom.keepAlive, Atom.withLabel('indoor-maps:paths'))

export type PathPreview = {
  /** What differs from the project's file. */
  changed: string[]
  doors: string[]
  /** Paths, roads and walks whose snow clearing differs. */
  snow: string[]
  wrong: ReturnType<typeof pathProblems>
  /** Paths that no walk from the bus shelter reaches any more. */
  apart: string[]
  /** What the page draws and routes on. With something to fix, the last that worked. */
  network: Walking
}
export const pathPreviewAtom = Atom.make((get): AsyncResult.AsyncResult<PathPreview, Error> => {
  const last = Option.getOrUndefined(get.self<AsyncResult.AsyncResult<PathPreview, Error>>())
  return AsyncResult.map(AsyncResult.all([get(readPathsAtom), get(pathsAtom)]), ([read, desk]) => {
    const wrong = [...pathProblems(desk), ...doorProblems(desk)]
    const changed = differentPaths(desk, desk.file)
    const doors = differentDoors(desk, desk.file)
    const snow = differentSnow(desk.edits, desk.file)
    try {
      return { changed, doors, snow, wrong, apart: cutOff(desk), network: read.network(desk.edits) }
    } catch {
      const before = last && AsyncResult.isSuccess(last) ? last.value.network : read.network(desk.file)
      return {
        changed,
        doors,
        snow,
        wrong: wrong.length ? wrong : [{ message: 'The paths could not be joined up. Undo the last change.' }],
        apart: [],
        network: before,
      }
    }
  })
}).pipe(Atom.withLabel('indoor-maps:path-preview'))

/** What is chosen on the map or in the panel, and what is being drawn. */
export type PathTool = {
  path?: string
  /** One of its points, or one stretch of it. */
  node?: string
  edge?: string
  /** A door is being chosen for `node`. */
  connect?: true
  /** A line in progress: a new path, or `path` carried on from `end`. */
  draw?: { end?: string; spots: Spot[] }
  /** Several paths are being chosen, to change together. */
  many?: string[]
  /** Snow clearing is being set: on this route, or on the one chosen next, and between these points of it. */
  snow?: { id?: string; from?: SnowEnd; to?: SnowEnd; section?: true }
  /** What `show` brings into view, when that is less than the whole path. */
  at?: XY[]
  /** Points let go near another path join it. */
  join: boolean
  /** Asks the map to show this path. Each request is a new number. */
  show?: number
}
export const pathToolAtom = Atom.make<PathTool>({ join: true }).pipe(
  Atom.keepAlive,
  Atom.withLabel('indoor-maps:path-tool'),
)

/** Writes the project's own file. Only the local dev server can. */
export const savePathsAtom = toolRuntime
  .fn(({ hash, edits }: SavedPaths, get) =>
    Effect.gen(function* () {
      const { fetch } = yield* Fetch
      const files = yield* DataFiles
      const saved = yield* Effect.tryPromise({
        try: async (signal): Promise<SavedPaths | undefined> => {
          if (!import.meta.env.DEV) throw Error('Only the local dev server can save to the project.')
          const reply = await fetch(files.url('/__dev_indoor_paths'), {
            method: 'PUT',
            headers: { 'Content-Type': 'application/json' },
            body: JSON.stringify({ hash, edits }),
            signal,
          })
          if (reply.status === 409) return undefined
          const answer = (await reply.json().catch(() => ({}))) as Partial<SavedPaths> & { error?: string }
          if (!reply.ok || !answer.hash || !answer.edits) throw Error(answer.error || 'The project was not saved.')
          return { hash: answer.hash, edits: answer.edits }
        },
        catch: failed,
      })
      get.set(savedPathsAtom, saved)
      if (!saved) {
        get.refresh(readPathsAtom)
        return 'stale' as const
      }
      // Steps back stay possible, and so do changes made while it was being saved.
      const { kept } = get(keptPathsAtom)
      if (kept) get.set(keptPathsAtom, { was: saved.edits, history: kept.history })
      get.refresh(campusAtom)
      return 'saved' as const
    }),
  )
  .pipe(Atom.withLabel('indoor-maps:save-paths'))

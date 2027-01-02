/**
 * Studio projects kept on this device: named saves, and one recovery copy per visit. The older saves
 * in localStorage are copied in once (`adoptAtom`), and never written over a save of the same name.
 */
import * as Effect from 'effect/Effect'
import { Atom } from 'effect/reactivity'
import { isoNow } from '@/lib/state/clock'
import { afterQuiet } from '@/lib/state/quiet'
import { readFailure } from '@/lib/state/reads'
import { toolRuntime } from '@/lib/state/runtime'
import { LocalStore, type StorePlace } from '@/lib/state/services'
import { studioCodec, type StudioProject } from '../project'

export const STUDIO_PLACE: StorePlace = {
  database: 'pgmaps-urban-studio-v1',
  store: 'library',
  version: 1,
  stores: ['library'],
}
const SAVED = 'saved-'
const DRAFT = 'draft-'
/** Names already copied from localStorage, for a collection that had to stay there. */
const ADOPTED = 'adopted'
/** Recovery copies kept from earlier visits, including this one. */
export const MAX_DRAFTS = 5

const library = Effect.map(LocalStore, (service) => service.open(STUDIO_PLACE))
const parsed = (data: unknown) => Effect.try({ try: () => studioCodec.parse(data), catch: readFailure })

export interface StudioDraft {
  savedAt: string
  project: StudioProject
}

/** The names of the saved projects, in alphabetical order. */
export const savedNamesAtom = toolRuntime
  .atom(
    Effect.gen(function* () {
      const keys = yield* (yield* library).keys
      return keys
        .filter((key) => key.startsWith(SAVED))
        .map((key) => key.slice(SAVED.length))
        .sort((a, b) => a.localeCompare(b, undefined, { numeric: true }))
    }),
  )
  .pipe(Atom.withLabel('urban:saved-names'))

export const saveProjectAtom = toolRuntime
  .fn((project: StudioProject) =>
    Effect.gen(function* () {
      const store = yield* library
      const value = yield* parsed(project)
      yield* store.set(SAVED + value.name, value)
      return value.name
    }),
  )
  .pipe(Atom.withLabel('urban:save'))

export const openProjectAtom = toolRuntime
  .fn((name: string) =>
    Effect.gen(function* () {
      const data = yield* (yield* library).get<unknown>(SAVED + name)
      if (data === undefined)
        return yield* Effect.fail(readFailure(Error('This saved project is no longer available.')))
      return yield* parsed(data)
    }),
  )
  .pipe(Atom.withLabel('urban:open'))

export const removeProjectAtom = toolRuntime
  .fn((name: string) => Effect.flatMap(library, (store) => store.remove(SAVED + name)))
  .pipe(Atom.withLabel('urban:remove'))

/**
 * Copies saves from an older collection. A save that differs from one already kept under its name
 * is kept beside it. Returns only once every copy has been written.
 */
export const adoptAtom = toolRuntime
  .fn((projects: readonly StudioProject[]) =>
    Effect.gen(function* () {
      const store = yield* library
      const adopted = new Set((yield* store.get<string[]>(ADOPTED)) ?? [])
      for (const project of projects) {
        if (adopted.has(project.name)) continue
        let name = project.name
        for (let n = 2; ; n++) {
          const kept = yield* store.get<unknown>(SAVED + name)
          if (kept === undefined) yield* store.set(SAVED + name, { ...project, name })
          if (kept === undefined || JSON.stringify(kept) === JSON.stringify({ ...project, name })) break
          name = project.name.slice(0, 72) + ' (' + n + ')'
        }
        adopted.add(project.name)
        yield* store.set(ADOPTED, [...adopted])
      }
    }),
  )
  .pipe(Atom.withLabel('urban:adopt'))

/** After the last copy is removed from localStorage, a new collection there starts afresh. */
export const adoptedAllAtom = toolRuntime
  .fn(() => Effect.flatMap(library, (store) => store.remove(ADOPTED)))
  .pipe(Atom.withLabel('urban:adopted-all'))

const drafts = Effect.gen(function* () {
  const store = yield* library
  const found: { id: string; draft: StudioDraft }[] = []
  for (const key of yield* store.keys) {
    if (!key.startsWith(DRAFT)) continue
    const draft = yield* store.get<StudioDraft>(key)
    if (draft) found.push({ id: key.slice(DRAFT.length), draft })
  }
  return found.sort((a, b) => b.draft.savedAt.localeCompare(a.draft.savedAt))
})

/** The newest recovery copy that can be opened. A visit reads it once, before it writes its own. */
export const lastDraftAtom = toolRuntime
  .atom(
    Effect.gen(function* () {
      for (const { id, draft } of yield* drafts) {
        try {
          return { id, savedAt: draft.savedAt, project: studioCodec.parse(draft.project) }
        } catch {
          // Leave a copy a newer version wrote: that version can still open it.
        }
      }
      return null
    }),
  )
  .pipe(Atom.keepAlive, Atom.withLabel('urban:last-draft'))

/** Keeps the visit's recovery copy once the edits pause. Each new edit restarts the wait. */
export const keepDraftAtom = toolRuntime
  .fn(({ id, project, replaces }: { id: string; project: StudioProject; replaces?: string }) =>
    afterQuiet(
      400,
      Effect.gen(function* () {
        const store = yield* library
        yield* store.set(DRAFT + id, { savedAt: yield* isoNow, project } satisfies StudioDraft)
        if (replaces && replaces !== id) yield* store.remove(DRAFT + replaces)
        for (const old of (yield* drafts).slice(MAX_DRAFTS)) if (old.id !== id) yield* store.remove(DRAFT + old.id)
        return project
      }),
    ),
  )
  .pipe(Atom.withLabel('urban:keep-draft'))

export const dropDraftAtom = toolRuntime
  .fn((id: string) => Effect.flatMap(library, (store) => store.remove(DRAFT + id)))
  .pipe(Atom.withLabel('urban:drop-draft'))

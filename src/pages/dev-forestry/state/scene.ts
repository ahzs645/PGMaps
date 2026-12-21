/**
 * The scene open on the page, kept in this browser, and what stales the run (`docs/state-atoms.md`, **A page hook's
 * `useState` cluster**).
 *
 * The scene starts with what `ToolState` gives (`loadInitialScene`, read from localStorage before the page mounts);
 * the IndexedDB copy is read once (`sceneLoadAtom`) and taken only when it is at least as new as localStorage's and
 * nothing has been edited since the page opened. Every edit is written to both, carrying a revision: localStorage at
 * once, IndexedDB's put queued behind the last, so a reload in between keeps the last edit.
 *
 * What stales the run is `sceneFingerprint` (`sceneInput.ts`), and only that: `sceneKeyAtom` is the fingerprint, a
 * string, so an edit that leaves it the same (a review record, a tree-free area, a view of interest) changes nothing
 * downstream. Portable: the stores come from `sceneStoreAtom`, given by `state/web.ts`.
 */
import * as Data from 'effect/Data'
import * as Effect from 'effect/Effect'
import { Atom } from 'effect/reactivity'

import { createEmptyScene, parseScene, type ForestryScene } from '../scene'
import { sceneFingerprint } from '../sceneInput'

/** Where the scene is kept: the browser's in `state/web.ts` (localStorage and the tools database), a test's fake. */
export type SceneStore = {
  /** The revision localStorage holds now (0 when none). */
  storedRevision: () => number
  /** The IndexedDB copy, or null when there is none. */
  load: () => Promise<{ scene: unknown; revision: number } | null>
  /** localStorage, at once. */
  keep: (scene: ForestryScene, revision: number) => void
  /** IndexedDB, committed later. */
  save: (scene: ForestryScene, revision: number) => Promise<void>
}

const refuse = () => {
  throw Error('No scene store was given: mount the page in ToolState with its web bindings.')
}

export const sceneStoreAtom = Atom.make<SceneStore>({
  storedRevision: () => 0,
  load: () => Promise.reject(Error('No scene store was given.')),
  keep: refuse,
  save: () => Promise.reject(Error('No scene store was given.')),
}).pipe(Atom.keepAlive, Atom.withLabel('visual-quality:scene-store'))

/** The scene as it stands; the page's registry starts it with the scene read before the page mounted. */
export const sceneValueAtom = Atom.make<ForestryScene>(createEmptyScene()).pipe(
  Atom.keepAlive,
  Atom.withLabel('visual-quality:scene-value'),
)

/** The revisions and the write queue, one record a registry. */
export type ScenePersistence = {
  /** An edit was made since the page opened: the IndexedDB copy, read later, is then not taken. */
  changed: boolean
  /** The revision last written (or the newest read). */
  revision: number
  /** The newest revision read when the page opened, before the page wrote its own. */
  loaded: number
  queue: Promise<void>
}

export const scenePersistenceAtom = Atom.make(
  (): ScenePersistence => ({ changed: false, revision: 0, loaded: 0, queue: Promise.resolve() }),
).pipe(Atom.keepAlive, Atom.withLabel('visual-quality:scene-persistence'))

/** The scene, written by the page's edits: `set(sceneAtom, (scene) => …)` as `setScene` was. */
export const sceneAtom = Atom.writable(
  (get) => get(sceneValueAtom),
  (ctx, action: ForestryScene | ((scene: ForestryScene) => ForestryScene)) => {
    ctx.get(scenePersistenceAtom).changed = true
    const current = ctx.get(sceneValueAtom)
    ctx.set(sceneValueAtom, typeof action === 'function' ? action(current) : action)
  },
).pipe(Atom.keepAlive, Atom.withLabel('visual-quality:scene'))

/** Whether the IndexedDB copy has been read (or failed to read): nothing is written before. */
export const sceneReadyAtom = Atom.make(false).pipe(Atom.keepAlive, Atom.withLabel('visual-quality:scene-ready'))

/** A storage failure the page shows. */
export const sceneWarningAtom = Atom.make<string | null>(null).pipe(
  Atom.keepAlive,
  Atom.withLabel('visual-quality:scene-warning'),
)

class SceneLoadFailure extends Data.TaggedError('SceneLoadFailure')<{ readonly message: string }> {}

/** Reads the IndexedDB copy once, while the page reads this. */
export const sceneLoadAtom = Atom.make((get) => {
  const store = get(sceneStoreAtom)
  const kept = get.once(scenePersistenceAtom)
  const localRevision = store.storedRevision()
  kept.revision = Math.max(kept.revision, localRevision)
  kept.loaded = kept.revision
  return Effect.tryPromise({
    try: () => store.load(),
    catch: (e) =>
      new SceneLoadFailure({ message: `Stored scene could not be loaded: ${String(e)}. Import your scene backup.` }),
  }).pipe(
    Effect.tap((saved) =>
      Effect.sync(() => {
        if (!saved) return
        kept.revision = Math.max(kept.revision, saved.revision)
        kept.loaded = kept.revision
        if (!kept.changed && saved.revision >= localRevision) {
          const parsed = parseScene(saved.scene)
          if (parsed) get.registry.set(sceneValueAtom, parsed)
        }
      }),
    ),
    Effect.catchTag('SceneLoadFailure', (failure) =>
      Effect.sync(() => get.registry.set(sceneWarningAtom, failure.message)),
    ),
    Effect.ensuring(Effect.sync(() => get.registry.set(sceneReadyAtom, true))),
    Effect.asVoid,
  )
}).pipe(Atom.keepAlive, Atom.withLabel('visual-quality:scene-load'))

/**
 * The scene's save, an effect the page mounts (`usePersistentScene`): each time the scene changes once it is ready, the
 * effect writes it, localStorage at once with the next revision, IndexedDB queued behind the last write. Reading the
 * atom only describes the write; it is made when the registry runs the effect, and nothing is written before the
 * stored copy has been read (`sceneReadyAtom`). Answers the revision written, or null before ready.
 */
export const sceneSaveAtom = Atom.make((get) => {
  if (!get(sceneReadyAtom)) return Effect.succeed<number | null>(null)
  const scene = get(sceneValueAtom)
  const store = get(sceneStoreAtom)
  const kept = get.once(scenePersistenceAtom)
  const warn = (e: unknown) =>
    get.registry.set(
      sceneWarningAtom,
      `Scene storage failed: ${String(e)}. Export the scene or workspace to preserve your changes.`,
    )
  return Effect.sync(() => {
    const next = ++kept.revision
    store.keep(scene, next)
    // Queued behind the last write, and kept going when a newer edit replaces this effect: a write once started ends.
    kept.queue = kept.queue
      .catch(() => {})
      .then(() => store.save(scene, next))
      .catch(warn)
    return next
  }).pipe(Effect.catchCause((cause) => Effect.sync(() => (warn(cause), null))))
}).pipe(Atom.withLabel('visual-quality:scene-save'))

/**
 * The run's key for the scene: `sceneFingerprint`, null while the scene has an invalid number. Only an edit that
 * changes it stales the run.
 */
export const sceneKeyAtom = Atom.make((get) => sceneFingerprint(get(sceneValueAtom))).pipe(
  Atom.withLabel('visual-quality:scene-key'),
)

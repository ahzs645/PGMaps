/**
 * The legal rules workbench's state, as atoms (`docs/state-atoms.md`): the rule library as this browser holds it, read
 * once as the page opens, and the one case reviewed on the page with the scenario it was loaded from.
 *
 * The library is read and written through `packLibraryAtom`, whose browser value is `src/lib/legal/library.ts`
 * (bundled releases and the ones installed in this browser, given by `state/web.ts`); a test gives its own. Portable.
 */
import * as Effect from 'effect/Effect'
import { Atom } from 'effect/reactivity'
import type { ReviewCase } from '@/lib/legal/review/reviewCase'
import type { Pack } from '../../../../packages/legal-rules/src/contract'

/** Where the rule library is read and releases installed. */
export interface PackLibrary {
  readonly load: () => Promise<Pack[]>
  readonly install: (raw: unknown[]) => Promise<Pack[]>
}

const refuse = () => Promise.reject(Error('No rule library was given: mount the workbench in ToolState.'))

export const packLibraryAtom = Atom.make<PackLibrary>({ load: refuse, install: refuse }).pipe(
  Atom.keepAlive,
  Atom.withLabel('legal-workbench:pack-library'),
)

/**
 * The library the page shows: the bundled releases (given through `ToolState`) until this browser's have been read,
 * and if they cannot be.
 */
export const libraryAtom = Atom.make<Pack[]>([]).pipe(Atom.keepAlive, Atom.withLabel('legal-workbench:library'))

/** What opening the library found: nothing to say, or why this browser's releases could not be read. */
export type LibraryOpening = { readonly error?: string }

/**
 * Reads this browser's library once, as the page opens, and keeps it in `libraryAtom`. A failure leaves the bundled
 * releases and says why.
 */
export const libraryOpenAtom = Atom.make((get) => {
  const library = get.once(packLibraryAtom)
  return Effect.tryPromise({
    try: () => library.load(),
    catch: (e) => (e instanceof Error ? e.message : 'Unable to process the file.'),
  }).pipe(
    Effect.tap((loaded) => Effect.sync(() => get.set(libraryAtom, loaded))),
    Effect.as<LibraryOpening>({}),
    Effect.catch((error) => Effect.succeed<LibraryOpening>({ error })),
  )
}).pipe(Atom.keepAlive, Atom.withLabel('legal-workbench:library-open'))

/** The case reviewed on the page (started through `ToolState` with the profile's current releases). */
export const workbenchReviewAtom = Atom.make<ReviewCase>({ selected: [], sets: {}, date: '' }).pipe(
  Atom.keepAlive,
  Atom.withLabel('legal-workbench:review'),
)

/** The scenario loaded, and whether the case still holds only its answers. */
export const loadedScenarioAtom = Atom.make<{ id: string; untouched: boolean } | null>(null).pipe(
  Atom.keepAlive,
  Atom.withLabel('legal-workbench:loaded-scenario'),
)

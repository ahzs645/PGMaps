/**
 * This device's local workbench, by kind (`docs/state-atoms.md`, **`useSyncExternalStore` stores**).
 * Portable.
 *
 * Every panel that lists one kind reads the same atom, so a kind is listed once for all of them and
 * again on each committed write (in this tab or another) rather than once per panel. A list that
 * fails is empty with its message, as before. The store itself (Dexie's IndexedDB database and its
 * live query) is given by the web bindings (`state/web.ts`), which also type the records: a record
 * may hold a `Blob`, which a portable module does not name, so here a record is opaque.
 */
import * as Effect from 'effect/Effect'
import { Atom } from 'effect/reactivity'

export interface LocalWorkbenchStore {
  /** The records of one kind, or every record, newest first (`listLocalWorkbench`). */
  readonly list: (kind?: string) => Promise<readonly unknown[]>
  /** Calls back after each committed write. Returns the unsubscribe (`subscribeLocalWorkbench`). */
  readonly subscribe: (listener: () => void) => () => void
}

export const localWorkbenchStoreAtom = Atom.make<LocalWorkbenchStore>({
  list: () => Promise.reject(Error('No local workbench was given.')),
  subscribe: () => () => {},
}).pipe(Atom.keepAlive, Atom.withLabel('nechako:local-workbench-store'))

/** Counts the store's committed writes while some list is read: one subscription for every kind. */
const writesAtom = Atom.make((get) => {
  let writes = 0
  get.addFinalizer(get(localWorkbenchStoreAtom).subscribe(() => get.setSelf(++writes)))
  return writes
}).pipe(Atom.withLabel('nechako:local-workbench-writes'))

/** Which records: one kind (`LocalWorkbenchKind`), or `all`. */
export type LocalWorkbenchList = string

export const localWorkbenchRecordsAtom = Atom.family((which: LocalWorkbenchList) =>
  Atom.make((get) => {
    get(writesAtom)
    const store = get(localWorkbenchStoreAtom)
    return Effect.tryPromise({
      try: () => store.list(which === 'all' ? undefined : which),
      catch: (reason) => (reason instanceof Error ? reason : Error(String(reason))),
    })
  }).pipe(Atom.withLabel(`nechako:local-workbench:${which}`)),
)

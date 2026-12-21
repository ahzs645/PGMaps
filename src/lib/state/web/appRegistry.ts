/**
 * The web app's one registry for state no single tool owns (`docs/state-atoms.md`, **Registries**):
 * the person's own raster sources, saved contents presets, the copied look. Every tool, migrated or
 * not, reads the same value, so a source added in one tool is there in another.
 *
 * Read and write app atoms only through this module (`useAppAtomValue`, `useAppAtomSet`,
 * `appRegistry`), never `@effect/atom-react`'s hooks, which read the tool's own registry. Web only,
 * and never imported by the shell: the build fails if Effect's atoms reach it.
 */
import { AtomRegistry, type Atom } from 'effect/reactivity'
import { useCallback, useSyncExternalStore } from 'react'
import { servicesAtom } from '../runtime'
import { webServices } from './services'

export const appRegistry: AtomRegistry.AtomRegistry = AtomRegistry.make({
  initialValues: [[servicesAtom, webServices]],
})

/** An app atom's value; re-renders when it changes. */
export function useAppAtomValue<A>(atom: Atom.Atom<A>): A {
  const subscribe = useCallback((onChange: () => void) => appRegistry.subscribe(atom, onChange), [atom])
  const read = useCallback(() => appRegistry.get(atom), [atom])
  return useSyncExternalStore(subscribe, read, read)
}

/** Writes an app atom; the function is the same on every render. */
export function useAppAtomSet<R, W>(atom: Atom.Writable<R, W>): (value: W) => void {
  return useCallback((value: W) => appRegistry.set(atom, value), [atom])
}

/**
 * An app atom as the `get`/`subscribe`/`set` store a module kept before, for code outside React and
 * for readers that have not moved (`docs/state-atoms.md`, **`useSyncExternalStore` stores**).
 */
export function appStore<A>(atom: Atom.Writable<A>) {
  return {
    get: (): A => appRegistry.get(atom),
    subscribe: (listener: () => void): (() => void) => appRegistry.subscribe(atom, listener),
    set: (value: A): void => appRegistry.set(atom, value),
    update: (change: (value: A) => A): void => appRegistry.update(atom, change),
  }
}

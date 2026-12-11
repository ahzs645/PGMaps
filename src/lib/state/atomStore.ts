/**
 * An atom in a registry as a small store (`docs/state-atoms.md`, **An atom as a store**), for code
 * that expects `get`, `subscribe` and `set` rather than a registry: a live lesson's actions, a
 * handler outside React, an unmigrated hook built on `useSyncExternalStore`. The road designer's
 * files dialog (`filesDialogStore`, `dev-forestry-roads/state/session.ts`) is the first. The store
 * is made from the tool's registry (`useToolRegistry()`), never a module-level one. Portable.
 */
import type { Atom, AtomRegistry } from 'effect/reactivity'

export interface AtomStore<A> {
  /** The value now, read when called (a handler reads it when it runs). */
  readonly get: () => A
  /** Calls back on each change. Returns the unsubscribe. */
  readonly subscribe: (listener: () => void) => () => void
  /** Writes `next`, unless `same` says it is the value already held: then nothing changes and nobody is told. */
  readonly set: (next: A) => void
}

/** Every field of `a` and `b` the same (`Object.is`): an object state rewritten with what it holds. */
export const sameFields = <A extends object>(a: A, b: A): boolean => {
  const keys = Object.keys(a) as (keyof A)[]
  return keys.length === Object.keys(b).length && keys.every((key) => Object.is(a[key], b[key]))
}

export function atomStore<A>(
  registry: AtomRegistry.AtomRegistry,
  atom: Atom.Writable<A>,
  same: (a: A, b: A) => boolean = Object.is,
): AtomStore<A> {
  return {
    get: () => registry.get(atom),
    subscribe: (listener) => registry.subscribe(atom, () => listener()),
    set: (next) => {
      if (!same(registry.get(atom), next)) registry.set(atom, next)
    },
  }
}

/**
 * A capability atom (`docs/state-atoms.md`, **A capability atom for what a portable module cannot
 * import**): what a portable module needs and cannot import (a worker client, a browser storage, a
 * reader with Vite-only imports) as a value atom. Its default refuses by name, so a registry that
 * was not given one (a test, a component rendered outside its tool's `ToolState`) fails plainly at
 * the call rather than reaching a browser global; the tool's web bindings give the browser's through
 * `ToolState`'s initial values, a test its own. A capability every platform has (the network, data
 * files, a chosen file, the clock) is a service in `services.ts` instead. Portable.
 */
import { Atom } from 'effect/reactivity'

/** A call that refuses with `message`: a capability's default method. */
export const refusing =
  (message: string) =>
  (..._args: unknown[]): Promise<never> =>
    Promise.reject(Error(message))

/** The capability's atom: `keepAlive` (a capability is never reset) and labelled, starting from `refusal`. */
export function capabilityAtom<T>(label: string, refusal: T): Atom.Writable<T> {
  return Atom.make<T>(refusal).pipe(Atom.keepAlive, Atom.withLabel(label))
}

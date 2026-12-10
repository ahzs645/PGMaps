/**
 * ICESat-2 terrain checks made while the designer is open, by terrain and road (`state/icesat2.ts`),
 * in the designer's registry: a check keeps running while its section is folded or Review is left,
 * and goes with the designer. Never in the project file: the photons are re-read from SlideRule on
 * demand, and a check belongs to the terrain it was made on.
 */
import { useAtomValue } from '@effect/atom-react'
import { Atom, type AtomRegistry } from 'effect/reactivity'
import { icesat2CheckAtom, icesat2RunAtom, type Icesat2Ask } from '../state/icesat2'

export { icesat2Key, type Icesat2Run } from '../state/icesat2'

export function getIcesat2Run(registry: AtomRegistry.AtomRegistry, key: string) {
  return registry.get(icesat2RunAtom(key))
}

export function useIcesat2Run(key: string) {
  return useAtomValue(icesat2RunAtom(key))
}

/** Starts the check for `key`; the run's state is `useIcesat2Run(key)`. */
export function startIcesat2Check(registry: AtomRegistry.AtomRegistry, key: string, ask: Icesat2Ask) {
  registry.set(icesat2CheckAtom(key), ask)
}

/** Cancel: aborts the check's reads and forgets it. */
export function cancelIcesat2Check(registry: AtomRegistry.AtomRegistry, key: string) {
  registry.set(icesat2CheckAtom(key), Atom.Interrupt)
}

/** Records why a check could not start. */
export function setIcesat2Error(registry: AtomRegistry.AtomRegistry, key: string, message: string) {
  registry.set(icesat2RunAtom(key), { status: 'error', message })
}

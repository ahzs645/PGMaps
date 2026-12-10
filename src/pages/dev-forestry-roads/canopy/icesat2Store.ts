/**
 * ICESat-2 terrain checks made this session, by terrain and road (`state/icesat2.ts`), read from the
 * web app's registry so a check outlives its section and the designer's visit, as the module's map
 * did. Never in the project file: the photons are re-read from SlideRule on demand, and a check
 * belongs to the terrain it was made on.
 */
import { Atom } from 'effect/reactivity'
import { appRegistry, useAppAtomValue } from '@/lib/state/web/appRegistry'
import { icesat2CheckAtom, icesat2RunAtom, type Icesat2Ask } from '../state/icesat2'

export { icesat2Key, type Icesat2Run } from '../state/icesat2'

export function getIcesat2Run(key: string) {
  return appRegistry.get(icesat2RunAtom(key))
}

export function useIcesat2Run(key: string) {
  return useAppAtomValue(icesat2RunAtom(key))
}

/** Starts the check for `key`; the run's state is `useIcesat2Run(key)`. */
export function startIcesat2Check(key: string, ask: Icesat2Ask) {
  appRegistry.set(icesat2CheckAtom(key), ask)
}

/** Cancel: aborts the check's reads and forgets it. */
export function cancelIcesat2Check(key: string) {
  appRegistry.set(icesat2CheckAtom(key), Atom.Interrupt)
}

/** Records why a check could not start. */
export function setIcesat2Error(key: string, message: string) {
  appRegistry.set(icesat2RunAtom(key), { status: 'error', message })
}

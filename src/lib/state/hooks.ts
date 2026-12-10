/**
 * React hooks over a tool's atoms that `@effect/atom-react` does not give (`docs/state-atoms.md`).
 */
import { useAtomSet, useAtomValue } from '@effect/atom-react'
import { Atom, type AsyncResult } from 'effect/reactivity'
import { useEffect } from 'react'

/**
 * A function atom the calling component owns: the run it starts belongs to this mount, and leaving
 * (unmounting, or a `key` change) interrupts it and puts the atom back to its first state, as an
 * `AbortController` aborted in a cleanup did. What a run keeps for longer it writes to an atom of
 * its own before it ends.
 */
export function useOwnedRun<Arg, A, E>(
  atom: Atom.AtomResultFn<Arg, A, E>,
): readonly [AsyncResult.AsyncResult<A, E>, (arg: Arg | Atom.Reset | Atom.Interrupt) => void] {
  const result = useAtomValue(atom)
  const set = useAtomSet(atom)
  useEffect(() => () => set(Atom.Reset), [set])
  return [result, set as (arg: Arg | Atom.Reset | Atom.Interrupt) => void] as const
}

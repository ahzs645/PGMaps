/**
 * React hooks over a tool's atoms that `@effect/atom-react` does not give (`docs/state-atoms.md`).
 */
import { RegistryContext, useAtomSet, useAtomValue } from '@effect/atom-react'
import * as Option from 'effect/Option'
import { AsyncResult, Atom } from 'effect/reactivity'
import { useCallback, useContext, useEffect, useMemo, useState } from 'react'
import { lastRead, type LastRead } from '../results'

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

/**
 * A panel's click-started read whose value is its own state (`readStates`, `@/lib/state/reads`):
 * the state (`idle` before the first click and after Cancel), the click, and Cancel. The panel owns
 * the run (`useOwnedRun`), so leaving it aborts the read, as its `AbortController` did.
 */
export function usePanelRead<Ask, S, E>(atom: Atom.AtomResultFn<Ask, S, E>, idle: S) {
  const [result, set] = useOwnedRun(atom)
  return {
    state: Option.getOrElse(AsyncResult.value(result), () => idle),
    start: (ask: Ask) => set(ask),
    cancel: () => set(Atom.Reset),
  }
}

/**
 * A callback that runs `atom` again, **without mounting it**. `@effect/atom-react`'s
 * `useAtomRefresh` mounts its atom, so a read the page has switched off (it reads another atom in
 * its place while off) would start on the first render anyway. Refreshing an atom nobody reads does
 * nothing until it is read; refreshing one that is read interrupts its run and starts another.
 */
export function useRefresh(atom: Atom.Atom<unknown>): () => void {
  const registry = useContext(RegistryContext)
  return useCallback(() => registry.refresh(atom), [registry, atom])
}

/**
 * A read a panel shows and can retry: its last value, whether one is going, its settled failure
 * (`lastRead`, `@/lib/state/results`) and `retry`, which refreshes the atom in this registry.
 * Nechako's bundled snapshot files and layers (`maps/nechako/state/web.tsx`).
 */
export function useRead<A, E>(atom: Atom.Atom<AsyncResult.AsyncResult<A, E>>): LastRead<A> & { retry: () => void } {
  const registry = useContext(RegistryContext)
  const result = useAtomValue(atom)
  const retry = useCallback(() => registry.refresh(atom), [atom, registry])
  return useMemo(() => ({ ...lastRead(result), retry }), [result, retry])
}

/**
 * Joins a read that panels share and that numbers its reads (`@/lib/state/numberedReads`). The
 * first panel's mount is the read's own: reading the atom builds it, which asks read 1. A panel that
 * mounts while another holds it (or just after the last let go, before the registry drops it) asks
 * one fresh read, in its own registry only, through `peek`. Returns the number of the first read
 * whose answer this panel may show (`answeredSince`): any earlier one was asked before it mounted.
 */
export function useJoinedRead<A>(
  atom: Atom.Atom<A>,
  options: { readonly asked: (value: A) => number; readonly peek: (value: A) => void },
): number {
  const registry = useContext(RegistryContext)
  const [joined] = useState(() => registry.getNodes().has(atom))
  const [first] = useState(() => options.asked(registry.get(atom)) + (joined ? 1 : 0))
  // Read as it was on mount: a panel peeks once, when it joins.
  const [peek] = useState(() => options.peek)
  useEffect(() => {
    if (joined) peek(registry.get(atom))
  }, [joined, registry, atom, peek])
  return first
}

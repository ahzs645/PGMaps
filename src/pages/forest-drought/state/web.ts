/**
 * Forest drought's web bindings (`docs/state-atoms.md`, **Portable atoms and their bindings**): the
 * browser's worker and table loader, given to the portable atoms through `ToolState`, and the hooks
 * the panels read them with. Everything else in `state/` is portable.
 *
 * Keep the `new Worker(new URL('…', import.meta.url))` written out here: Vite finds workers only by
 * that literal.
 */
import { useAtomSet, useAtomValue } from '@effect/atom-react'
import * as Cause from 'effect/Cause'
import * as Option from 'effect/Option'
import { AsyncResult, Atom } from 'effect/reactivity'
import { useCallback, useEffect, useMemo } from 'react'
import { loadPublishedDataset } from '@/features/forest-drought/publishedLoader'
import { useToolRegistry } from '@/lib/state/web/ToolState'
import type { WorkerStarter } from '@/lib/state/worker'
import { publishedAttemptAtom, publishedDatasetAtom, publishedLoaderAtom, type PublishedLoader } from './published'
import {
  CANCELLED,
  droughtIdleAtom,
  droughtRunAtom,
  droughtWorkerAtom,
  idleAfterChange,
  type SimulationInput,
  type SimulationState,
} from './simulation'

const droughtWorker: WorkerStarter = {
  start: () => new Worker(new URL('../drought.worker.ts', import.meta.url), { type: 'module' }),
}
const publishedLoader: PublishedLoader = { load: (signal) => loadPublishedDataset(signal) }

/** The browser's worker and loader, as `ToolState`'s initial values. */
export const droughtBindings = [
  [droughtWorkerAtom, droughtWorker],
  [publishedLoaderAtom, publishedLoader],
] as const

/**
 * The custom calculation's run as the panel uses it: its state, Run, Cancel and what a change of
 * inputs does. The run belongs to the panel: unmounting it stops the worker.
 */
export function useDroughtSimulation() {
  const result = useAtomValue(droughtRunAtom)
  const setRun = useAtomSet(droughtRunAtom)
  const idle = useAtomValue(droughtIdleAtom)
  const setIdle = useAtomSet(droughtIdleAtom)
  useEffect(() => () => setRun(Atom.Reset), [setRun])
  const state: SimulationState = Option.getOrElse(AsyncResult.value(result), () => idle)

  const registry = useToolRegistry()
  const invalidate = useCallback(() => {
    const now = Option.getOrElse(AsyncResult.value(registry.get(droughtRunAtom)), () => registry.get(droughtIdleAtom))
    setIdle(idleAfterChange(now))
    setRun(Atom.Reset)
  }, [registry, setIdle, setRun])
  const cancel = useCallback(() => {
    setIdle({ status: 'idle', message: CANCELLED })
    setRun(Atom.Reset)
  }, [setIdle, setRun])
  const run = useCallback((input: SimulationInput) => setRun(input), [setRun])
  return { state, run, cancel, invalidate }
}

/** The published table: the dataset once read, the error that withholds it, and Retry. */
export function usePublishedDataset() {
  const result = useAtomValue(publishedDatasetAtom)
  const setAttempt = useAtomSet(publishedAttemptAtom)
  return useMemo(() => {
    const dataset = AsyncResult.isSuccess(result) ? result.value : null
    const error =
      AsyncResult.isFailure(result) && !result.waiting
        ? Option.match(AsyncResult.error(result), {
            onSome: (failure) => failure.message,
            onNone: () => {
              const squashed = Cause.squash(result.cause)
              return squashed instanceof Error ? squashed.message : 'Published data could not load.'
            },
          })
        : ''
    return { dataset, error, retry: () => setAttempt((n) => n + 1) }
  }, [result, setAttempt])
}

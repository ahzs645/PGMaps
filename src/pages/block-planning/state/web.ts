/**
 * The planner's web bindings (`docs/state-atoms.md`, **Portable atoms and their bindings**): the
 * browser's workers, given to the portable atoms through `ToolState`, and the hooks the panels read
 * them with. Everything else in `state/` is portable.
 *
 * Keep each `new Worker(new URL('…', import.meta.url))` written out here: Vite finds workers only by
 * that literal.
 */
import { useAtomSet, useAtomValue } from '@effect/atom-react'
import * as Option from 'effect/Option'
import { AsyncResult, Atom } from 'effect/reactivity'
import { useOwnedRun } from '@/lib/state/web/hooks'
import type { WorkerStarter } from '@/lib/state/worker'
import type { Plan } from '../plan'
import { planWorkerAtom } from './analysis'
import { baselineWorkerAtom } from './baseline'
import { boardCheckWorkerAtom } from './boardCheck'
import { oldForestConnectionAtom, oldForestWorkerAtom, type OldForestRunState } from './oldForest'
import { riparianWorkerAtom } from './riparian'

const planWorker: WorkerStarter = {
  start: () => new Worker(new URL('../plan.worker.ts', import.meta.url), { type: 'module' }),
}
const baselineWorker: WorkerStarter = {
  start: () => new Worker(new URL('../baseline.worker.ts', import.meta.url), { type: 'module' }),
}
const oldForestWorker: WorkerStarter = {
  start: () => new Worker(new URL('../oldForest/oldForest.worker.ts', import.meta.url), { type: 'module' }),
}
const boardCheckWorker: WorkerStarter = {
  start: () => new Worker(new URL('../boardCheck.worker.ts', import.meta.url), { type: 'module' }),
}
const riparianWorker: WorkerStarter = {
  start: () => new Worker(new URL('../riparian.worker.ts', import.meta.url), { type: 'module' }),
}

/** The browser's workers, as `ToolState`'s initial values. */
export const plannerWorkers = [
  [planWorkerAtom, planWorker],
  [baselineWorkerAtom, baselineWorker],
  [oldForestWorkerAtom, oldForestWorker],
  [boardCheckWorkerAtom, boardCheckWorker],
  [riparianWorkerAtom, riparianWorker],
] as const

const IDLE: OldForestRunState = { status: 'idle' }

/**
 * An old forest calculation as its panel shows it: its state, the click that starts it, and Cancel,
 * which stops the page's old forest worker (and so the other panel's run and the map's draw, which
 * share it), losing the session's reads.
 */
export function useOldForestRun<E>(atom: Atom.AtomResultFn<{ plan: Plan; key: string }, OldForestRunState, E>) {
  const result = useAtomValue(atom)
  const set = useAtomSet(atom)
  const connection = useAtomValue(oldForestConnectionAtom)
  return {
    run: Option.getOrElse(AsyncResult.value(result), () => IDLE),
    calculate: (ask: { plan: Plan; key: string }) => set(ask),
    cancel: () => {
      connection.stop()
      set(Atom.Reset)
    },
  }
}

/**
 * A panel's click-started read whose value is its own state (`readStates`): the state (`idle`
 * before the first click and after Cancel), the click, and Cancel. The panel owns the run, so
 * leaving it aborts the read, as its `AbortController` did.
 */
export function usePanelRead<Ask, S, E>(atom: Atom.AtomResultFn<Ask, S, E>, idle: S) {
  const [result, set] = useOwnedRun(atom)
  return {
    state: Option.getOrElse(AsyncResult.value(result), () => idle),
    start: (ask: Ask) => set(ask),
    cancel: () => set(Atom.Reset),
  }
}

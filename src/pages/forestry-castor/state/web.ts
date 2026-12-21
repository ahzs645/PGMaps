/**
 * Castor's web bindings (`docs/state-atoms.md`, **Portable atoms and their bindings**): the
 * browser's scenario worker and report builder, given to the portable atoms through `ToolState`, and
 * the hooks the page reads them with. Everything else in `state/` is portable.
 *
 * Keep the `new Worker(new URL('…', import.meta.url))` written out here: Vite finds workers only by
 * that literal. The report worker is started by `reportClient.ts`, which streams the scenario to it.
 */
import { useAtomSet, useAtomValue } from '@effect/atom-react'
import * as Option from 'effect/Option'
import { AsyncResult, Atom } from 'effect/reactivity'
import { useCallback, useEffect } from 'react'
import type { CastorConfig, CastorProject, CastorResult } from '@/features/forestry-castor/types'
import { useToolRegistry } from '@/lib/state/web/ToolState'
import type { WorkerStarter } from '@/lib/state/worker'
import { buildCastorReportInWorker } from '../reportClient'
import { castorReportBuilderAtom, type CastorReportBuilder } from './report'
import {
  CANCELLED,
  castorRestingAtom,
  castorRunAtom,
  castorWorkerAtom,
  restingAfterChange,
  type CastorSimulationState,
} from './simulation'

const castorWorker: WorkerStarter = {
  start: () => new Worker(new URL('../castor.worker.ts', import.meta.url), { type: 'module' }),
}
const reportBuilder: CastorReportBuilder = {
  build: async (project, result, { signal, rasterFormat, onProgress }) =>
    buildCastorReportInWorker(project, result, {
      signal,
      rasterFormat,
      brand: await (await import('@/branding/store')).brandForExport(),
      onProgress,
    }),
}

/** The browser's worker and report builder, as `ToolState`'s initial values. */
export const castorBindings = [
  [castorWorkerAtom, castorWorker],
  [castorReportBuilderAtom, reportBuilder],
] as const

/**
 * The scenario run as the page uses it: its state, Run, Cancel, what a change of inputs does, and a
 * result restored from a session. The run belongs to the page: leaving it stops the worker.
 */
export function useCastorSimulation() {
  const result = useAtomValue(castorRunAtom)
  const setRun = useAtomSet(castorRunAtom)
  const resting = useAtomValue(castorRestingAtom)
  const setResting = useAtomSet(castorRestingAtom)
  const registry = useToolRegistry()
  useEffect(() => () => setRun(Atom.Reset), [setRun])
  const state: CastorSimulationState = Option.getOrElse(AsyncResult.value(result), () => resting)

  const invalidate = useCallback(() => {
    const now = Option.getOrElse(AsyncResult.value(registry.get(castorRunAtom)), () => registry.get(castorRestingAtom))
    setResting(restingAfterChange(now))
    setRun(Atom.Reset)
  }, [registry, setResting, setRun])
  const cancel = useCallback(() => {
    setResting({ status: 'idle', message: CANCELLED })
    setRun(Atom.Reset)
  }, [setResting, setRun])
  const restore = useCallback(
    (restored: CastorResult) => {
      setResting({ status: 'complete', result: restored, elapsedMs: 0 })
      setRun(Atom.Reset)
    },
    [setResting, setRun],
  )
  const run = useCallback((project: CastorProject, config: CastorConfig) => setRun({ project, config }), [setRun])
  return { state, run, cancel, invalidate, restore }
}

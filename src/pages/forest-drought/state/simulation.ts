/**
 * The custom calculation's worker run, as atoms (`docs/state-atoms.md`, **Workers**). Writing a
 * request to `droughtRunAtom` starts a worker; a newer request, Cancel (a reset) or the page going
 * terminates the older one, which the hand-written generation counter did before. What the panel
 * shows while nothing runs (a cancelled run, inputs changed) is `droughtIdleAtom`. Portable: the
 * worker comes from `droughtWorkerAtom`, given by `state/web.ts`.
 */
import { Atom } from 'effect/reactivity'
import * as Stream from 'effect/Stream'
import { noWorker, workerReplies, type WorkerFailure, type WorkerStarter } from '@/lib/state/worker'
import type { SimulationRequest, SimulationResponse } from '../protocol'

type Complete = Extract<SimulationResponse, { type: 'complete' }>
export type SimulationState =
  | { status: 'idle'; message?: string }
  | { status: 'running'; fraction: number }
  | { status: 'complete'; data: Complete }
  | { status: 'error'; message: string }

export type SimulationInput = Omit<SimulationRequest, 'id'>

const WORKER_FAILED = 'The browser could not start or complete the calculation worker. Reload this page and try again.'
export const INPUTS_CHANGED = 'Inputs changed. Run the calculation again to refresh the results.'
export const CANCELLED = 'Calculation cancelled. You can change the inputs or run it again.'

/** How the calculation worker is started: the browser's from `state/web.ts`, a test's fake. */
export const droughtWorkerAtom = Atom.make<WorkerStarter>(noWorker('the drought calculation')).pipe(
  Atom.keepAlive,
  Atom.withLabel('forest-drought:worker'),
)

/** What the panel shows while no run is going. */
export const droughtIdleAtom = Atom.make<SimulationState & { status: 'idle' }>({ status: 'idle' }).pipe(
  Atom.keepAlive,
  Atom.withLabel('forest-drought:idle'),
)

/** One run: running with its fraction, then complete or an error. */
export const droughtRunAtom = Atom.fn((input: SimulationInput, get) => {
  const replies = workerReplies<SimulationResponse>(
    get(droughtWorkerAtom).start,
    { ...input, id: 0 } satisfies SimulationRequest,
    { last: (reply) => reply.type !== 'progress', startFailure: WORKER_FAILED },
  ).pipe(
    Stream.map(
      (response): SimulationState =>
        response.type === 'progress'
          ? { status: 'running', fraction: response.fraction }
          : response.type === 'complete'
            ? { status: 'complete', data: response }
            : { status: 'error', message: response.message },
    ),
    Stream.catchTag('WorkerFailure', (failure: WorkerFailure) =>
      Stream.succeed<SimulationState>({ status: 'error', message: failure.message }),
    ),
  )
  return Stream.concat(Stream.succeed<SimulationState>({ status: 'running', fraction: 0 }), replies)
}).pipe(Atom.withLabel('forest-drought:run'))

/** What the idle state says once the inputs change after `previous`. */
export const idleAfterChange = (previous: SimulationState): SimulationState & { status: 'idle' } => ({
  status: 'idle',
  message: previous.status === 'idle' ? previous.message : INPUTS_CHANGED,
})

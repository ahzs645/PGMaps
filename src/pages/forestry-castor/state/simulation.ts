/**
 * Castor's scenario run, as atoms (`docs/state-atoms.md`, **Workers**). Writing a project and its
 * settings to `castorRunAtom` starts a worker that reports progress, sends the result in chunks
 * (`chunks.ts`) and then completes; a newer run, Cancel (a reset), a failed chunk or the page going
 * terminates it, which the hand-written generation counter did before. What the page shows while
 * no run is going (a message, or a result restored from a session) is `castorRestingAtom`.
 * Portable: the worker comes from `castorWorkerAtom`, given by `state/web.ts`.
 */
import { Atom } from 'effect/reactivity'
import * as Stream from 'effect/Stream'
import type { CastorConfig, CastorProgress, CastorProject, CastorResult } from '@/features/forestry-castor/types'
import { noWorker, workerReplies, type WorkerFailure, type WorkerStarter } from '@/lib/state/worker'
import { CastorChunkAssembler } from '../chunks'
import type { CastorRequest, CastorResponse } from '../protocol'

export type CastorSimulationState =
  | { status: 'idle'; message?: string }
  | { status: 'running'; progress: CastorProgress }
  | { status: 'complete'; result: CastorResult; elapsedMs: number }
  | { status: 'error'; message: string }

export type CastorResting = Extract<CastorSimulationState, { status: 'idle' | 'complete' }>

export const WORKER_FAILED =
  'The forest calculation worker could not complete. Check the scenario size, then try again.'
export const INPUTS_CHANGED = 'Inputs changed. Run again to refresh the results.'
export const CANCELLED = 'Scenario cancelled. Your inputs are ready to edit or run again.'

/** How the scenario worker is started: the browser's from `state/web.ts`, a test's fake. */
export const castorWorkerAtom = Atom.make<WorkerStarter>(noWorker('the Castor scenario')).pipe(
  Atom.keepAlive,
  Atom.withLabel('forestry-castor:worker'),
)

/** What the page shows while no run is going. */
export const castorRestingAtom = Atom.make<CastorResting>({ status: 'idle' }).pipe(
  Atom.keepAlive,
  Atom.withLabel('forestry-castor:resting'),
)

const message = (cause: unknown, fallback: string) => (cause instanceof Error ? cause.message : fallback)

/** One run, from its first progress to its result or error. */
export const castorRunAtom = Atom.fn((ask: { project: CastorProject; config: CastorConfig }, get) => {
  const assembler = new CastorChunkAssembler()
  const replies = workerReplies<CastorResponse>(
    get(castorWorkerAtom).start,
    { id: 0, project: ask.project, config: ask.config } satisfies CastorRequest,
    { last: (reply) => reply.type === 'complete' || reply.type === 'error', startFailure: WORKER_FAILED },
  ).pipe(
    Stream.map((response): CastorSimulationState | null => {
      if (response.type === 'progress') return { status: 'running', progress: response.progress }
      if (response.type === 'chunk') {
        try {
          assembler.accept(response.chunk)
          return null
        } catch (cause) {
          return { status: 'error', message: message(cause, 'The result could not be received.') }
        }
      }
      if (response.type === 'error') return { status: 'error', message: response.message }
      try {
        return { status: 'complete', result: assembler.result(), elapsedMs: response.elapsedMs }
      } catch (cause) {
        return { status: 'error', message: message(cause, 'The result was incomplete.') }
      }
    }),
    Stream.filter((state): state is CastorSimulationState => state !== null),
    // A chunk that cannot be taken in ends the run: the stream stops and the worker with it.
    Stream.takeUntil((state) => state.status !== 'running'),
    Stream.catchTag('WorkerFailure', (failure: WorkerFailure) =>
      Stream.succeed<CastorSimulationState>({ status: 'error', message: failure.message }),
    ),
  )
  const first: CastorSimulationState = {
    status: 'running',
    progress: { phase: 'simulation', completed: 0, total: ask.config.periods, message: 'Preparing forest scenario…' },
  }
  return Stream.concat(Stream.succeed(first), replies)
}).pipe(Atom.withLabel('forestry-castor:run'))

/** What the resting state says once the inputs change after `previous`. */
export const restingAfterChange = (previous: CastorSimulationState): CastorResting => ({
  status: 'idle',
  message: previous.status === 'idle' ? previous.message : INPUTS_CHANGED,
})

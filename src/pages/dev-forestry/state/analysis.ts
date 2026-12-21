/**
 * The visibility analysis run (`docs/state-atoms.md`, **Workers**): forward and reverse runs share one analysis worker,
 * kept between runs with the terrain tiles and vegetation reads it holds (`analysis.worker.ts`), so standing at the
 * next viewpoint does not read the inventory again.
 *
 * - A run is started by a click (Run, standing at a viewpoint, an export that reads the run), never by an edit: the
 *   scene only stales it (`state/scene.ts`, `sceneKeyAtom`).
 * - Starting one supersedes the other: a worker still working is stopped (there is no safe point to interrupt a
 *   sightline loop from inside), an idle one is kept. A run the stop ends reads as cancelled (`idle`), never
 *   `running`, so a forward run left waiting never holds the road view and the batch tools.
 * - A superseded run's replies are dropped: each ask carries its own `requestId`, which the worker echoes.
 *
 * Portable: the worker comes from `analysisWorkerAtom`, given by `state/web.ts`.
 */
import * as Option from 'effect/Option'
import * as Stream from 'effect/Stream'
import { AsyncResult, Atom } from 'effect/reactivity'

import {
  exclusiveAsks,
  noWorker,
  withErrorText,
  workerConnection,
  type ExclusiveConnection,
  type WorkerStarter,
} from '@/lib/state/worker'
import type { ReverseViewshedResult } from '../reverseViewshed'
import type { AnalysisInput, AnalysisProgress, AnalysisResult, ReverseInput } from '../types'

export type AnalysisState = {
  status: 'idle' | 'running' | 'ready' | 'error'
  progress: AnalysisProgress | null
  result: AnalysisResult | null
  error: string | null
}

export type ReverseState = {
  status: 'idle' | 'running' | 'ready' | 'error'
  progress: AnalysisProgress | null
  result: ReverseViewshedResult | null
  error: string | null
}

export const IDLE_STATE: AnalysisState = { status: 'idle', progress: null, result: null, error: null }
export const IDLE_REVERSE: ReverseState = { status: 'idle', progress: null, result: null, error: null }
const RUNNING = { status: 'running', progress: null, result: null, error: null } as const

/** What the page asks the worker (`analysisWorkerMessages.ts`'s requests, less the replay and its `Blob`). */
export type AnalysisAsk = { type: 'analyze'; input: AnalysisInput } | { type: 'reverse'; input: ReverseInput }

/** The worker's replies these runs read (`analysisWorkerMessages.ts`, less the replay's archive). */
export type AnalysisReply =
  | { type: 'progress'; requestId: number; progress: AnalysisProgress }
  | { type: 'result'; requestId: number; result: AnalysisResult }
  | { type: 'reverse-result'; requestId: number; result: ReverseViewshedResult }
  | { type: 'error'; requestId: number; message: string }

/** How the analysis worker starts: the browser's in `state/web.ts`, a test's fake. */
export const analysisWorkerAtom = Atom.make<WorkerStarter>(noWorker('the visibility analysis')).pipe(
  Atom.keepAlive,
  Atom.withLabel('visual-quality:analysis-worker'),
)

/** What a worker that stops with no message of its own says. */
export const WORKER_STOPPED = 'The analysis worker stopped unexpectedly'

/** The shared worker, one ask at a time (`exclusiveAsks`): a busy worker is stopped for the next run, an idle one kept. */
export type AnalysisChannel = ExclusiveConnection<AnalysisAsk, AnalysisReply>

const lastReply = (reply: AnalysisReply) => reply.type !== 'progress'

/** The one analysis worker forward and reverse runs share, stopped when the registry goes. */
export const analysisChannelAtom = Atom.make((get): AnalysisChannel => {
  const starter = get(analysisWorkerAtom)
  const connection = workerConnection<AnalysisAsk, AnalysisReply>(
    () => withErrorText(starter.start(), WORKER_STOPPED),
    {
      post: (ask, requestId) => ({ ...ask, requestId }),
      idOf: (reply) => reply.requestId,
      last: lastReply,
    },
  )
  get.addFinalizer(() => connection.stop())
  return exclusiveAsks(connection, { last: lastReply })
}).pipe(Atom.keepAlive, Atom.withLabel('visual-quality:analysis-channel'))

/**
 * One run's replies as the page's state: running first, then progress, then the answer. A worker that fails reads as
 * an error, a stop (another run, Cancel) as cancelled. The stream never fails.
 */
function runStates<S>(
  channel: AnalysisChannel,
  ask: AnalysisAsk,
  options: { idle: S; running: S; state: (reply: AnalysisReply) => S | null; failed: (message: string) => S },
): Stream.Stream<S> {
  const replies = channel.ask(ask).pipe(
    Stream.map(options.state),
    Stream.filter((state): state is S => state !== null),
    Stream.catchTags({
      // Another run or Cancel stopped the worker: this run reads as cancelled.
      WorkerStopped: () => Stream.succeed(options.idle),
      WorkerFailure: (failure) => Stream.succeed(options.failed(failure.message)),
    }),
  )
  return Stream.concat(Stream.succeed(options.running), replies)
}

/** The forward run: written the scene's input, it runs. Reset (Cancel) puts it back to idle. */
export const analysisRunAtom = Atom.fn((input: AnalysisInput, get) =>
  runStates<AnalysisState>(
    get(analysisChannelAtom),
    { type: 'analyze', input },
    {
      idle: IDLE_STATE,
      running: RUNNING,
      state: (reply) =>
        reply.type === 'progress'
          ? { ...RUNNING, progress: reply.progress }
          : reply.type === 'result'
            ? { status: 'ready', progress: null, result: reply.result, error: null }
            : reply.type === 'error'
              ? { status: 'error', progress: null, result: null, error: reply.message }
              : null,
      failed: (error) => ({ status: 'error', progress: null, result: null, error }),
    },
  ),
).pipe(Atom.keepAlive, Atom.withLabel('visual-quality:analysis-run'))

/** The reverse viewshed run, on the same worker. */
export const reverseRunAtom = Atom.fn((input: ReverseInput, get) =>
  runStates<ReverseState>(
    get(analysisChannelAtom),
    { type: 'reverse', input },
    {
      idle: IDLE_REVERSE,
      running: RUNNING,
      state: (reply) =>
        reply.type === 'progress'
          ? { ...RUNNING, progress: reply.progress }
          : reply.type === 'reverse-result'
            ? { status: 'ready', progress: null, result: reply.result, error: null }
            : reply.type === 'error'
              ? { status: 'error', progress: null, result: null, error: reply.message }
              : null,
      failed: (error) => ({ status: 'error', progress: null, result: null, error }),
    },
  ),
).pipe(Atom.keepAlive, Atom.withLabel('visual-quality:reverse-run'))

/** A run's state from its atom: idle before the first run and after Cancel, running until its first reply shows. */
export function runState<S extends { status: string }>(
  result: AsyncResult.AsyncResult<S, unknown>,
  idle: S,
  running: S,
): S {
  const value = AsyncResult.value(result)
  if (Option.isNone(value)) return AsyncResult.isWaiting(result) ? running : idle
  return value.value
}

/** The forward run's state, as the page and the sidebar read it. */
export const analysisStateAtom = Atom.make((get) =>
  runState(get(analysisRunAtom), IDLE_STATE, RUNNING as AnalysisState),
).pipe(Atom.withLabel('visual-quality:analysis-state'))

/** The reverse run's state. */
export const reverseStateAtom = Atom.make((get) =>
  runState(get(reverseRunAtom), IDLE_REVERSE, RUNNING as ReverseState),
).pipe(Atom.withLabel('visual-quality:reverse-state'))

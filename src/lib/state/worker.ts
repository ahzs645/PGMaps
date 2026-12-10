/**
 * A worker as an Effect (`docs/state-atoms.md`, **Workers**): started when the effect runs, sent one
 * message, answered once, and terminated when the effect's scope closes, whether it answered, failed
 * or was interrupted because a newer request superseded it.
 *
 * DOM-free apart from the `Worker` the caller's factory makes.
 */
import * as Data from 'effect/Data'
import * as Effect from 'effect/Effect'
import type * as Scope from 'effect/Scope'

/** The worker could not start or reported an error outside its own answer. */
export class WorkerFailure extends Data.TaggedError('WorkerFailure')<{ readonly message: string }> {}

export interface WorkerHandle {
  postMessage(message: unknown, transfer?: Transferable[]): void
  terminate(): void
  onmessage: ((event: MessageEvent) => void) | null
  onerror: ((event: ErrorEvent) => void) | null
}

/**
 * Starts the worker, posts `message` and succeeds with the first answer's `data`. The worker is
 * terminated when the surrounding scope closes: in an atom, when its inputs change or nobody reads
 * it any more; elsewhere, wrap the call in `Effect.scoped`.
 */
export const workerCall = <Answer>(
  start: () => WorkerHandle,
  message: unknown,
  options: { transfer?: Transferable[]; startFailure?: string } = {},
): Effect.Effect<Answer, WorkerFailure, Scope.Scope> =>
  Effect.acquireRelease(Effect.sync(start), (worker) => Effect.sync(() => worker.terminate())).pipe(
    Effect.flatMap((worker) =>
      Effect.callback<Answer, WorkerFailure>((resume) => {
        worker.onmessage = (event) => resume(Effect.succeed(event.data as Answer))
        worker.onerror = (event) =>
          resume(
            Effect.fail(new WorkerFailure({ message: event.message || options.startFailure || 'The worker failed.' })),
          )
        worker.postMessage(message, options.transfer ?? [])
      }),
    ),
  )

/**
 * A read that reports progress through a callback, as a stream (`docs/state-atoms.md`, **A read
 * started by a click**). The planner's DataBC readers (`readMappedEvidence`, `readGroundInstruments`,
 * `readMappedCrossings`) take `fetch`, a `signal` and an `onProgress`; this gives each progress line
 * and then the answer as stream elements, and aborts the read's `signal` when the stream is
 * interrupted (a second click, Cancel, the panel going), as the panels' `AbortController` did.
 *
 * Portable. A candidate for `src/lib/state/` once another tool needs it.
 */
import * as Cause from 'effect/Cause'
import * as Data from 'effect/Data'
import * as Effect from 'effect/Effect'
import * as Exit from 'effect/Exit'
import * as Queue from 'effect/Queue'
import type * as Scope from 'effect/Scope'
import * as Stream from 'effect/Stream'

/** One element of a read: a progress report, or its answer (always the last). */
export type ReadStep<P, A> = { readonly progress: P } | { readonly done: A }

export const readWithProgress = <P, A, E>(
  read: (signal: AbortSignal, onProgress: (progress: P) => void) => Promise<A>,
  failure: (error: unknown) => E,
): Stream.Stream<ReadStep<P, A>, E> =>
  Stream.callback<ReadStep<P, A>, E>((queue) =>
    Effect.tryPromise({
      try: (signal) => read(signal, (progress) => void Queue.offerUnsafe(queue, { progress })),
      catch: failure,
    }).pipe(
      Effect.exit,
      Effect.flatMap((exit) =>
        Effect.sync(() => {
          if (Exit.isSuccess(exit)) {
            Queue.offerUnsafe(queue, { done: exit.value })
            Queue.endUnsafe(queue)
          } else Queue.failCauseUnsafe(queue, exit.cause as Cause.Cause<E>)
        }),
      ),
      Effect.forkScoped,
    ),
  )

/** A read failed; `message` is what the panel prints. */
export class ReadFailure extends Data.TaggedError('ReadFailure')<{ readonly message: string }> {}

/** A read's error as the panels printed it. */
export const readFailure = (e: unknown) =>
  new ReadFailure({ message: e instanceof Error ? e.message : 'The read failed.' })

/** A module loaded for a read (JSTS with the overlays); its failure is the read's. */
export const loaded = <M>(load: () => Promise<M>) => Effect.tryPromise({ try: load, catch: readFailure })

/**
 * A panel's read as the states it shows: `first` at once, one state a progress report, then what
 * `done` makes of the answer (where the plan is written), or `failed` with the read's message. The
 * stream never fails: a failure is a state, as in the panels before.
 */
export function readStates<P, A, S, R>(options: {
  first: S
  read: Effect.Effect<Stream.Stream<ReadStep<P, A>, ReadFailure>, ReadFailure, R>
  progress: (progress: P) => S
  done: (answer: A) => S
  failed: (message: string) => S
}): Stream.Stream<S, never, Exclude<R, Scope.Scope>> {
  const steps = Stream.unwrap(options.read).pipe(
    Stream.mapEffect((step) =>
      'done' in step ? Effect.sync(() => options.done(step.done)) : Effect.succeed(options.progress(step.progress)),
    ),
    Stream.catchTag('ReadFailure', (failure: ReadFailure) => Stream.succeed(options.failed(failure.message))),
  )
  return Stream.concat(Stream.succeed(options.first), steps)
}

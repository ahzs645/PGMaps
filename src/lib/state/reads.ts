/**
 * Reads as atoms (`docs/state-atoms.md`, **Async reads** and **Progress from a callback**): a read
 * that reports progress through a callback as a stream, a panel's read as the states it shows, and a
 * family of reads keyed by their request. Each tool used to write its own; these are the one set,
 * and where two tools' streams behaved differently both shapes are kept (`readWithProgress` with
 * `readStates`, which never fails; `progressStream`, which fails). Portable.
 */
import * as Cause from 'effect/Cause'
import * as Data from 'effect/Data'
import * as Effect from 'effect/Effect'
import * as Exit from 'effect/Exit'
import * as Queue from 'effect/Queue'
import type * as Scope from 'effect/Scope'
import * as Stream from 'effect/Stream'
import { AsyncResult, Atom } from 'effect/reactivity'
import { toolRuntime } from './runtime'
import type { ToolServices } from './services'

/** One element of a read: a progress report, or its answer (always the last). */
export type ReadStep<P, A> = { readonly progress: P } | { readonly done: A }

/**
 * A plain function's read that takes a `signal` and an `onProgress` callback, as a stream: each
 * progress report, then the answer. Interrupting the stream (a second click, Cancel, the panel
 * going) aborts the read's `signal`. The stream fails with what `failure` makes of a rejection.
 * The block planner's DataBC readers (`readMappedEvidence`, `readGroundInstruments`,
 * `readMappedCrossings`) and the legal review's ground read.
 */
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

/** A read's error as the panels print it: an `Error`'s message, else "The read failed." */
export const readFailure = (e: unknown) =>
  new ReadFailure({ message: e instanceof Error ? e.message : 'The read failed.' })

/** A module loaded for a read (JSTS with the overlays); its failure is the read's. */
export const loaded = <M>(load: () => Promise<M>) => Effect.tryPromise({ try: load, catch: readFailure })

/**
 * A panel's read as the states it shows: `first` at once, one state a progress report, then what
 * `done` makes of the answer (where a record is written), or `failed` with the read's message. The
 * stream never fails: a failure is a state. `read` may ask for services; it runs after `first` is
 * shown. The block planner's panels and the legal review's ground read.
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

/**
 * A read that reports progress, as a stream that **fails** (the LiDAR tree reads): what `run` emits,
 * then what `last` makes of its answer. The stream fails with the read's failure, so the atom keeps
 * the last progress as its previous value, and an interrupted stream interrupts the read.
 */
export const progressStream = <P, A, E, R>(
  run: (emit: (progress: P) => void) => Effect.Effect<A, E, R>,
  last: (answer: A) => P,
): Stream.Stream<P, E, R> =>
  Stream.callback<P, E, R>((queue) =>
    run((progress) => void Queue.offerUnsafe(queue, progress)).pipe(
      Effect.exit,
      Effect.map((exit) => {
        if (Exit.isFailure(exit)) return void Queue.failCauseUnsafe(queue, exit.cause)
        Queue.offerUnsafe(queue, last(exit.value))
        Queue.endUnsafe(queue)
      }),
    ),
  )

/**
 * A family of reads keyed by their request (the LiDAR products). `request` must survive
 * `JSON.stringify` unchanged (strings, numbers, booleans): equal requests share one atom, and so one
 * read, in a registry. A request nobody reads any more is interrupted once its atom is let go, the
 * registry's idle time after its last reader (**Pitfalls**: about 400 ms).
 */
export function readFamily<Request, A, E>(
  label: string,
  read: (request: Request) => Effect.Effect<A, E, ToolServices>,
): (request: Request) => Atom.Atom<AsyncResult.AsyncResult<A, E>> {
  const family = Atom.family((key: string) =>
    toolRuntime.atom(Effect.suspend(() => read(JSON.parse(key) as Request))).pipe(Atom.withLabel(`${label}:${key}`)),
  )
  return (request) => family(JSON.stringify(request))
}

/**
 * Atoms keyed by a request object's identity, for a read whose request holds objects (a crown, a
 * file) that JSON cannot key: the hook memoizes the request, so the same inputs keep the same atom,
 * and a request nobody holds any more is let go with its atom.
 */
export function requestAtoms<Request extends object, A>(make: (request: Request) => Atom.Atom<A>) {
  const atoms = new WeakMap<Request, Atom.Atom<A>>()
  return (request: Request): Atom.Atom<A> => {
    let atom = atoms.get(request)
    if (!atom) atoms.set(request, (atom = make(request)))
    return atom
  }
}

/** What a hook reads while its read is off: never asked, always `Initial`. */
export const notAsked = <A = never, E = never>(label: string): Atom.Atom<AsyncResult.AsyncResult<A, E>> =>
  Atom.make(AsyncResult.initial<A, E>()).pipe(Atom.withLabel(label))

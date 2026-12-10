/**
 * The LiDAR tools' reads of their published products (`docs/state-atoms.md`, **Async reads**). Each
 * read is an effect atom of a family keyed by its request (the files, the source hash and the retry
 * count, as JSON), which replaces the hooks' `active` flags, abort controllers and keyed state:
 *
 * - a request nobody reads any more (another source hash, a retry, the page left) is interrupted
 *   when its atom is let go, the registry's idle time after its last reader, and its `signal` aborts;
 * - a read that runs past its time limit is aborted and fails with the message the tool printed;
 * - `fetch` comes from the registry's services, so a test gives its own.
 *
 * Every check a read makes is the same plain function as before. Portable.
 */
import * as Data from 'effect/Data'
import * as Cause from 'effect/Cause'
import * as Effect from 'effect/Effect'
import * as Exit from 'effect/Exit'
import * as Option from 'effect/Option'
import * as Queue from 'effect/Queue'
import * as Stream from 'effect/Stream'
import { AsyncResult, Atom } from 'effect/reactivity'
import { toolRuntime } from '@/lib/state/runtime'
import { Fetch, type FetchFn } from '@/lib/state/services'

/** A read failed; `message` is what the tool prints. */
export class LidarReadFailure extends Data.TaggedError('LidarReadFailure')<{ readonly message: string }> {}

/** What a hook shows of a read: its value, or its failure once nothing newer is running. */
export interface ReadShown<A> {
  data: A | null
  error: string
}

/** How a read's time limit and failures are reported. */
export interface ReadLimits {
  timeoutMs: number
  /** What a timed-out read says; without it, what `failed` makes of the abort. */
  timedOut?: string
  /** What a failure says; `String(error)` by default, which is what the tools printed before. */
  failed?: (error: unknown) => string
}

/**
 * Runs `read` with a signal that aborts when the effect is interrupted or after `timeoutMs`, failing
 * with the message the tool printed.
 */
export const limitedRead = <A>(
  read: (signal: AbortSignal) => Promise<A>,
  limits: ReadLimits,
): Effect.Effect<A, LidarReadFailure> =>
  Effect.tryPromise({
    try: async (interrupted) => {
      const controller = new AbortController()
      let timedOut = false
      const stop = () => controller.abort()
      interrupted.addEventListener('abort', stop, { once: true })
      const timer = setTimeout(() => {
        timedOut = true
        controller.abort()
      }, limits.timeoutMs)
      try {
        return await read(controller.signal)
      } catch (error) {
        throw new LidarReadFailure({
          message: timedOut && limits.timedOut !== undefined ? limits.timedOut : (limits.failed ?? String)(error),
        })
      } finally {
        clearTimeout(timer)
        interrupted.removeEventListener('abort', stop)
      }
    },
    catch: (error) => (error instanceof LidarReadFailure ? error : new LidarReadFailure({ message: String(error) })),
  })

/** `limitedRead` with the services' `fetch`. */
export const timedRead = <A>(
  read: (fetch: FetchFn, signal: AbortSignal) => Promise<A>,
  limits: ReadLimits,
): Effect.Effect<A, LidarReadFailure, Fetch> =>
  Effect.gen(function* () {
    const { fetch } = yield* Fetch
    return yield* limitedRead((signal) => read(fetch, signal), limits)
  })

/**
 * A family of reads keyed by their request. `request` must survive `JSON.stringify` unchanged (strings,
 * numbers, booleans): equal requests share one atom, and so one read, in a registry.
 */
export function readFamily<Request, A>(
  label: string,
  read: (request: Request) => Effect.Effect<A, LidarReadFailure, Fetch>,
): (request: Request) => Atom.Atom<AsyncResult.AsyncResult<A, LidarReadFailure>> {
  const family = Atom.family((key: string) =>
    toolRuntime.atom(Effect.suspend(() => read(JSON.parse(key) as Request))).pipe(Atom.withLabel(`${label}:${key}`)),
  )
  return (request) => family(JSON.stringify(request))
}

/**
 * Atoms keyed by a request object's identity, for a read whose request holds objects (a crown, the
 * segmentation it belongs to) that JSON cannot key: the hook memoizes the request, so the same inputs
 * keep the same atom, and a request nobody holds any more is let go with its atom.
 */
export function requestAtoms<Request extends object, A>(make: (request: Request) => Atom.Atom<A>) {
  const atoms = new WeakMap<Request, Atom.Atom<A>>()
  return (request: Request): Atom.Atom<A> => {
    let atom = atoms.get(request)
    if (!atom) atoms.set(request, (atom = make(request)))
    return atom
  }
}

/**
 * A read that reports progress, as a stream: what `run` emits, then what `last` makes of its answer.
 * The stream fails with the read's failure, keeping the last progress as the previous value, and an
 * interrupted stream interrupts the read (its signal aborts).
 */
export const progressStream = <P, A, R>(
  run: (emit: (progress: P) => void) => Effect.Effect<A, LidarReadFailure, R>,
  last: (answer: A) => P,
): Stream.Stream<P, LidarReadFailure, R> =>
  Stream.callback<P, LidarReadFailure, R>((queue) =>
    run((progress) => void Queue.offerUnsafe(queue, progress)).pipe(
      Effect.exit,
      Effect.map((exit) => {
        if (Exit.isFailure(exit)) return void Queue.failCauseUnsafe(queue, exit.cause)
        Queue.offerUnsafe(queue, last(exit.value))
        Queue.endUnsafe(queue)
      }),
    ),
  )

/** What nothing is read for: a hook reads this while its read is off. */
export const noRead = Atom.make(AsyncResult.initial<never, LidarReadFailure>()).pipe(Atom.withLabel('lidar:no-read'))

/**
 * A read's value and the failure to print. A failure shows only once nothing newer is running (a
 * retry clears it, as the keyed error state did); a value stays while the next is read.
 */
export function shownRead<A>(result: AsyncResult.AsyncResult<A, { readonly message: string }>): ReadShown<A> {
  const data = Option.getOrNull(AsyncResult.value(result))
  if (!AsyncResult.isFailure(result) || result.waiting) return { data, error: '' }
  const failure = Option.getOrUndefined(AsyncResult.error(result))
  return { data, error: failure ? failure.message : String(Cause.squash(result.cause)) }
}

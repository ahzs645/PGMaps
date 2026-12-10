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
 * Families, progress streams and what a hook shows are the shared ones (`@/lib/state/reads`,
 * `@/lib/state/results`). Every check a read makes is the same plain function as before. Portable.
 */
import * as Data from 'effect/Data'
import * as Effect from 'effect/Effect'
import { notAsked } from '@/lib/state/reads'
import { Fetch, type FetchFn } from '@/lib/state/services'

/** A read failed; `message` is what the tool prints. */
export class LidarReadFailure extends Data.TaggedError('LidarReadFailure')<{ readonly message: string }> {}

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

/** What nothing is read for: a hook reads this while its read is off. */
export const noRead = notAsked<never, LidarReadFailure>('lidar:no-read')

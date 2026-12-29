/**
 * Reading an effect atom's `AsyncResult` the way PGMaps' panels show it (`docs/state-atoms.md`,
 * **Showing a read**). Each tool used to write its own; these are the one set. Where two tools
 * printed a failure differently both ways are kept, and each function says which tools use it.
 * Portable.
 */
import * as Cause from 'effect/Cause'
import * as Option from 'effect/Option'
import { AsyncResult } from 'effect/reactivity'

/**
 * A failure's message. With no `fallback` (Food, Air Quality, PG Data, AVAST's candidates): an
 * `Error`'s message, even empty, else `String(error)`. With a `fallback` (the block planner): an
 * `Error`'s message when it has one, a thrown string as it is, else `fallback`.
 */
export function causeMessage(cause: Cause.Cause<unknown>, fallback?: string): string {
  const error = Cause.squash(cause)
  if (fallback === undefined) return error instanceof Error ? error.message : String(error)
  return error instanceof Error && error.message ? error.message : typeof error === 'string' ? error : fallback
}

/**
 * The message a settled failure carries, else `undefined` (while a newer run is going, after a
 * success, before the first answer). A defect prints `fallback`. The block planner's click reads.
 */
export function failureText<A, E>(result: AsyncResult.AsyncResult<A, E>, fallback: string): string | undefined {
  if (!AsyncResult.isFailure(result) || result.waiting) return undefined
  return causeMessage(result.cause, fallback)
}

/** The value a settled success carries, else `undefined` (a failure's earlier success is not shown). */
export const settledSuccess = <A, E>(result: AsyncResult.AsyncResult<A, E>): A | undefined =>
  AsyncResult.isSuccess(result) && !result.waiting ? result.value : undefined

/** What a section prints of a read: the result, whether it is going, and a settled failure's message. */
export interface ReadStatus<A, E> {
  readonly result: AsyncResult.AsyncResult<A, E>
  /** Before the first answer, or while a newer run is going. */
  readonly loading: boolean
  /** A settled failure's message (`causeMessage` without a fallback), else `null`. */
  readonly error: string | null
}

/** A read's status (PG Data's sections). */
export function readStatus<A, E>(result: AsyncResult.AsyncResult<A, E>): ReadStatus<A, E> {
  const loading = AsyncResult.isInitial(result) || result.waiting
  const error = AsyncResult.isFailure(result) && !result.waiting ? causeMessage(result.cause) : null
  return { result, loading, error }
}

/** What a hook shows of a read: its value, or its failure once nothing newer is running. */
export interface ReadShown<A> {
  data: A | null
  error: string
}

/**
 * A read's value and the failure to print (the LiDAR tools). A failure shows only once nothing
 * newer is running (a retry clears it); a value stays while the next is read. The typed failure's
 * `message` is printed, else `String` of the defect, and no failure is `''`.
 */
export function shownRead<A>(result: AsyncResult.AsyncResult<A, { readonly message: string }>): ReadShown<A> {
  const data = Option.getOrNull(AsyncResult.value(result))
  if (!AsyncResult.isFailure(result) || result.waiting) return { data, error: '' }
  const failure = Option.getOrUndefined(AsyncResult.error(result))
  return { data, error: failure ? failure.message : String(Cause.squash(result.cause)) }
}

/** What a panel shows of a read it can retry: its last value, whether one is going, and its failure. */
export interface LastRead<A> {
  /** The last success, kept while the next is read and after a failure. */
  readonly data: A | undefined
  /** Before the first answer, or while a newer run is going. */
  readonly loading: boolean
  /** A settled failure itself (`Cause.squash`), for a panel that prints it with `String`; else `undefined`. */
  readonly failure: unknown
  /** That failure's message (`causeMessage` without a fallback), else `''`. */
  readonly error: string
}

/** A read's last value and its settled failure (Nechako's snapshot files and layers, through `useRead`). */
export function lastRead<A, E>(result: AsyncResult.AsyncResult<A, E>): LastRead<A> {
  const failure = AsyncResult.isFailure(result) && !result.waiting ? Cause.squash(result.cause) : undefined
  return {
    data: Option.getOrUndefined(AsyncResult.value(result)),
    loading: AsyncResult.isInitial(result) || result.waiting,
    failure,
    error: failure === undefined ? '' : failure instanceof Error ? failure.message : String(failure),
  }
}

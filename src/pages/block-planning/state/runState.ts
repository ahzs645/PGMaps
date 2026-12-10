/**
 * Reading a click-started run's `AsyncResult` the way the planner's panels show it: the run's own
 * message when it failed, nothing while it runs or after it succeeds. Portable.
 */
import * as Cause from 'effect/Cause'
import { AsyncResult } from 'effect/reactivity'

/** The message a settled failure carries, else `undefined`. A defect prints `fallback`. */
export function failureText<A, E>(result: AsyncResult.AsyncResult<A, E>, fallback: string): string | undefined {
  if (!AsyncResult.isFailure(result) || result.waiting) return undefined
  const error = Cause.squash(result.cause)
  return error instanceof Error && error.message ? error.message : typeof error === 'string' ? error : fallback
}

/** The value a settled success carries, else `undefined` (a failure's earlier success is not shown). */
export const settledSuccess = <A, E>(result: AsyncResult.AsyncResult<A, E>): A | undefined =>
  AsyncResult.isSuccess(result) && !result.waiting ? result.value : undefined

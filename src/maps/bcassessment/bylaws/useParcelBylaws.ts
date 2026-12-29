import { AsyncResult, Atom } from 'effect/reactivity'
import { useEffect, useState } from 'react'
import { useOwnedRun } from '@/lib/state/web/hooks'
import { parcelReviewAtom } from '../state/parcelReview'
import type { Property } from '../types'
import type { ParcelScreen } from './screen'

/**
 * The selected parcel's bylaw review (`state/parcelReview.ts`). Selecting another parcel, Retry,
 * clearing the selection and leaving the page each stop the review still going.
 */
export function useParcelBylaws(parcel: Property | null) {
  const geometry = parcel?.geometry
  const pid = parcel?.pid ?? null
  const id = parcel?.id
  const [attempt, setAttempt] = useState(0)
  const [run, ask] = useOwnedRun(parcelReviewAtom)

  useEffect(() => {
    if (!id || !geometry) ask(Atom.Reset)
    else ask({ id, geometry, pid, attempt })
  }, [ask, id, geometry, pid, attempt])

  const answer = AsyncResult.isSuccess(run) ? run.value : undefined
  const reply =
    answer && answer.ask.id === id && answer.ask.geometry === geometry && answer.ask.attempt === attempt
      ? answer.reply
      : undefined

  return {
    result: reply?.result as ParcelScreen | undefined,
    error: reply?.error,
    retry: () => setAttempt((n) => n + 1),
  }
}

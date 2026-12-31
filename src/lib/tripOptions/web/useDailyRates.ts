/** Asks for the daily exchange rates once a day for the open trip. The request says nothing about it. */
import { useCallback, useEffect, useRef, useState } from 'react'
import { localDayOf } from '../../localDay'
import { fetchRates } from '../currency'
import { takeRates } from '../edits'
import type { TripOptions } from '../model'

export interface DailyRates {
  busy: boolean
  error: string | null
  refresh: () => void
  /** The same for an agent, which waits for it and hears what went wrong. */
  load: () => Promise<TripOptions>
}

const message = (error: unknown) => (error instanceof Error ? error.message : String(error))

export function useDailyRates(
  trip: TripOptions | null | undefined,
  /** Changes the trip without a step to undo. */
  update: (change: (trip: TripOptions) => TripOptions) => Promise<TripOptions>,
): DailyRates {
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState<string | null>(null)
  const id = trip?.id
  const currency = trip?.currency
  const load = useCallback(async () => {
    if (!currency) throw Error('Open a trip first.')
    const table = await fetchRates(
      (url) => fetch(url, { credentials: 'omit', referrerPolicy: 'no-referrer' }),
      currency,
    )
    return update((now) => (now.id === id ? takeRates(now, table, localDayOf()) : now))
  }, [id, currency, update])
  const refresh = useCallback(() => {
    setBusy(true)
    setError(null)
    load()
      .catch((e: unknown) => setError(message(e)))
      .finally(() => setBusy(false))
  }, [load])

  // Once for a trip and day, so without a connection it is not asked for again and again.
  const asked = useRef('')
  const stale = !!trip && trip.work.ratesOn !== localDayOf()
  const key = stale ? [id, localDayOf(), trip.work.ratesOn].join() : ''
  useEffect(() => {
    if (!key || asked.current === key) return
    asked.current = key
    load().then(
      () => setError(null),
      (e: unknown) => setError(message(e)),
    )
  }, [key, load])
  return { busy, error, refresh, load }
}

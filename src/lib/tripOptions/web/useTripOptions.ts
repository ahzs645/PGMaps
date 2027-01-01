/** React glue for one trip being decided: the live row, edits shown at once and written behind them, and undo. */
import { useCallback, useEffect, useRef, useState } from 'react'
import type { TripOptions, TripWork } from '../model'
import { keptTrip, keptTrips, putTripOptions, type TripHead } from './tripOptionsStore'

const message = (error: unknown) => (error instanceof Error ? error.message : String(error))
const UNDO_STEPS = 50

export function useKeptTrips() {
  const [trips, setTrips] = useState<TripHead[] | null>(null)
  useEffect(() => {
    const subscription = keptTrips.subscribe({ next: setTrips, error: () => setTrips([]) })
    return () => subscription.unsubscribe()
  }, [])
  return trips
}

interface Loaded {
  id: string
  /** `null` when this browser has no such trip. */
  trip: TripOptions | null
  undo: TripWork[]
  error: string | null
}

export function useTripOptions(id: string | null) {
  const [loaded, setLoaded] = useState<Loaded | null>(null)
  // The trip as last edited: a second edit in the same tick, as an agent makes, starts from the first.
  const latest = useRef<Loaded | null>(null)
  const writing = useRef(0)
  const show = useCallback((next: Loaded) => {
    latest.current = next
    setLoaded(next)
  }, [])

  useEffect(() => {
    if (!id) return
    const known = () => (latest.current?.id === id ? latest.current : null)
    const subscription = keptTrip(id).subscribe({
      // Also hears of edits in other tabs. While a write is under way the row read back may be older than ours.
      next: (trip) => {
        if (!writing.current) show({ id, trip, undo: known()?.undo ?? [], error: null })
      },
      error: (error: unknown) => show({ id, trip: known()?.trip ?? null, undo: [], error: message(error) }),
    })
    return () => subscription.unsubscribe()
  }, [id, show])

  const write = useCallback(
    async (next: Loaded & { trip: TripOptions }) => {
      show(next)
      writing.current++
      try {
        await putTripOptions(next.trip)
      } catch (error) {
        const now = latest.current
        if (now?.id === next.id) show({ ...now, error: 'Not saved in this browser: ' + message(error) })
      } finally {
        writing.current--
      }
    },
    [show],
  )

  /** Applies a change from `edits.ts` and resolves with the trip once it is kept. Throws what the change throws. */
  const edit = useCallback(
    async (change: (trip: TripOptions) => TripOptions): Promise<TripOptions> => {
      const now = latest.current
      if (!now?.trip || now.id !== id) throw Error('Open a trip first.')
      const trip = change(now.trip)
      if (trip !== now.trip)
        await write({ ...now, trip, error: null, undo: [...now.undo, now.trip.work].slice(-UNDO_STEPS) })
      return trip
    },
    [id, write],
  )

  /** A change that is nobody's, such as the day's exchange rates: kept, with no step to undo. */
  const update = useCallback(
    async (change: (trip: TripOptions) => TripOptions) => {
      const now = latest.current
      if (!now?.trip || now.id !== id) throw Error('Open a trip first.')
      const trip = change(now.trip)
      if (trip !== now.trip) await write({ ...now, trip })
      return trip
    },
    [id, write],
  )

  const undo = useCallback(() => {
    const now = latest.current
    const work = now?.undo.at(-1)
    if (!now?.trip || !work) return
    void write({ ...now, trip: { ...now.trip, work }, undo: now.undo.slice(0, -1), error: null })
  }, [write])

  const mine = loaded?.id === id ? loaded : null
  return {
    /** `undefined` while it is read, `null` when it is not here. */
    trip: id ? mine?.trip : null,
    error: mine?.error ?? null,
    canUndo: !!mine?.undo.length,
    edit,
    update,
    undo,
  }
}

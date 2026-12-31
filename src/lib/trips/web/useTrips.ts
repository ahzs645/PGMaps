/** React glue for the saved trips: live rows, and edits shown at once and written behind them. */
import { useCallback, useEffect, useRef, useState } from 'react'
import type { Trip } from '../model'
import { changeTrip, putTrip, removeTrip, savedTrips } from './tripStore'

const message = (error: unknown) => (error instanceof Error ? error.message : String(error))

export function useTrips() {
  /** `null` until the first read. */
  const [trips, setTrips] = useState<Trip[] | null>(null)
  const [error, setError] = useState<string | null>(null)
  // While a write is under way the rows read back may lack the latest keystroke: keep ours.
  const writing = useRef(0)

  useEffect(() => {
    const subscription = savedTrips.subscribe({
      next: (rows) => {
        if (!writing.current) setTrips(rows)
      },
      error: (e: unknown) => {
        setTrips((rows) => rows ?? [])
        setError(message(e))
      },
    })
    return () => subscription.unsubscribe()
  }, [])

  const write = useCallback(async (run: () => Promise<unknown>) => {
    writing.current++
    try {
      await run()
      setError(null)
    } catch (e) {
      setError('Not saved in this browser: ' + message(e))
    } finally {
      writing.current--
    }
  }, [])

  const save = useCallback(
    (trip: Trip) => {
      setTrips((rows) => [trip, ...(rows ?? []).filter((row) => row.id !== trip.id)])
      return write(() => putTrip(trip))
    },
    [write],
  )
  const change = useCallback(
    (id: string, edit: (trip: Trip) => Trip) => {
      setTrips((rows) => rows && rows.map((row) => (row.id === id ? edit(row) : row)))
      return write(() => changeTrip(id, edit))
    },
    [write],
  )
  const remove = useCallback(
    (id: string) => {
      setTrips((rows) => rows && rows.filter((row) => row.id !== id))
      return write(() => removeTrip(id))
    },
    [write],
  )
  return { trips, error, save, change, remove }
}

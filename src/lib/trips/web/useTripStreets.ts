/** The streets kept for one trip: what is held, and the download that fetches them. */
import { useCallback, useEffect, useRef, useState } from 'react'
import { mapSize } from '@/lib/fieldNotes/projectMaps'
import { downloadStreets } from '@/lib/fieldNotes/streetDownload'
import { tripStops, type Trip } from '../model'
import { overviewAround, streetsAround } from '../offline'
import { putTripStreets, removeTripStreets, tripStreets, type TripStreets } from './tripStore'

export const tripPoints = (trip: Trip) => tripStops(trip).flatMap((stop) => (stop.at ? [stop.at] : []))

/** Stops placed since the streets were kept. */
export function stopsWithoutStreets(trip: Trip, kept: TripStreets) {
  const known = new Set(kept.points.map(String))
  return tripPoints(trip).filter((at) => !known.has(String(at))).length
}

export const streetsSize = (kept: TripStreets) => mapSize(kept.map) + (kept.overview?.tiles.length ?? 0)

export function useTripStreets(tripId: string | null) {
  /** `undefined` while reading, `null` when none are kept. */
  const [held, setHeld] = useState<{ tripId: string; streets: TripStreets | null }>()
  const [progress, setProgress] = useState<{ tripId: string; done: number; total: number } | null>(null)
  const [error, setError] = useState<{ tripId: string; text: string } | null>(null)
  const job = useRef<AbortController | null>(null)
  useEffect(() => () => job.current?.abort(), [])
  useEffect(() => {
    if (!tripId) return
    const subscription = tripStreets(tripId).subscribe({
      next: (streets) => setHeld({ tripId, streets }),
      error: () => setHeld({ tripId, streets: null }),
    })
    return () => subscription.unsubscribe()
  }, [tripId])

  const downloadPoints = useCallback(async (trip: Pick<Trip, 'id' | 'name'>, points: [number, number][]) => {
    if (job.current) return
    const area = streetsAround(points)
    if (!area)
      return setError({ tripId: trip.id, text: 'These stops are too many or too far apart to keep one map for.' })
    const controller = new AbortController()
    job.current = controller
    setError(null)
    const wide = overviewAround(area.bounds)
    const total = area.tiles + (wide?.tiles ?? 0)
    const report = (done: number) => {
      if (!controller.signal.aborted) setProgress({ tripId: trip.id, done, total })
    }
    report(0)
    try {
      const name = trip.name || 'Trip'
      const map = await downloadStreets({ ...area, name }, fetch, controller.signal, ({ done }) => report(done))
      const overview =
        wide &&
        (await downloadStreets({ bounds: wide.bounds, detail: 7, name }, fetch, controller.signal, ({ done }) =>
          report(area.tiles + done),
        ))
      await putTripStreets({
        tripId: trip.id,
        savedAt: new Date().toISOString(),
        points,
        map,
        // The same fonts, so the record holds them once.
        ...(overview && { overview: { ...overview, fonts: map.fonts } }),
      })
    } catch (e) {
      if (!controller.signal.aborted)
        setError({ tripId: trip.id, text: 'The map was not saved. ' + (e instanceof Error ? e.message : String(e)) })
    } finally {
      job.current = null
      setProgress(null)
    }
  }, [])
  const download = useCallback((trip: Trip) => downloadPoints(trip, tripPoints(trip)), [downloadPoints])
  const cancel = useCallback(() => job.current?.abort(), [])
  const remove = useCallback((id: string) => removeTripStreets(id), [])
  return {
    streets: held && held.tripId === tripId ? held.streets : undefined,
    progress: progress?.tripId === tripId ? progress : null,
    busy: !!progress,
    error: error?.tripId === tripId ? error.text : null,
    download,
    downloadPoints,
    cancel,
    remove,
  }
}

import { useCallback, useEffect, useRef, useState } from 'react'
import { readFrames, readPlacedThumbnails, type FramesRead, type PlacedThumbnail } from '@/lib/airphotos/reads'
import { bestPerYear, framesOverPoint, type YearChoice } from '@/lib/airphotos/selection'

export type AirphotoReadState =
  | { status: 'idle' }
  | { status: 'loading'; count: number }
  | { status: 'error'; error: string }
  | {
      status: 'done'
      read: FramesRead
      years: YearChoice[]
      /** stac-airphoto-bc's placed thumbnails over the point, by `AIRP_ID`; empty where it has none. */
      placed: Map<number, PlacedThumbnail>
      /** Why the placed thumbnails are missing, when their read failed (the frames still stand). */
      placedError: string | null
    }

const keyOf = (p: readonly [number, number]) => `${p[0].toFixed(6)},${p[1].toFixed(6)}`

/** The browser's fetch, called unbound (it refuses any `this` but the window). */
const browserFetch = (url: string, init?: RequestInit) => fetch(url, init)

/**
 * Historic air photos over a point, read when `load` is called (a click), never because the map
 * moved. A new `load` aborts the read in flight; a new point aborts it too and clears the answer,
 * which was for another place.
 */
export function useAirphotosAt(point: readonly [number, number] | null) {
  const key = point ? keyOf(point) : ''
  const [held, setHeld] = useState<{ key: string; state: AirphotoReadState }>({ key: '', state: { status: 'idle' } })
  const controller = useRef<{ abort: AbortController; key: string } | null>(null)
  const pointRef = useRef({ point, key })
  useEffect(() => {
    pointRef.current = { point, key }
  })

  /** Reads for the hook's point, or for `at` when a click sets the point and reads at once. */
  const load = useCallback(async (given?: readonly [number, number]) => {
    const at = given ?? pointRef.current.point
    const atKey = given ? keyOf(given) : pointRef.current.key
    if (!at) return
    const setState = (state: AirphotoReadState) => setHeld({ key: atKey, state })
    controller.current?.abort.abort()
    const abort = new AbortController()
    controller.current = { abort, key: atKey }
    setState({ status: 'loading', count: 0 })
    try {
      const [lon, lat] = at
      const placedRead = readPlacedThumbnails({ fetch: browserFetch, signal: abort.signal, lon, lat }).then(
        (r) => ({ items: r.items, error: null as string | null }),
        (e: unknown) => ({ items: [] as PlacedThumbnail[], error: e instanceof Error ? e.message : String(e) }),
      )
      const read = await readFrames({
        fetch: browserFetch,
        signal: abort.signal,
        points: [[lon, lat]],
        onPage: (count) => !abort.signal.aborted && setState({ status: 'loading', count }),
      })
      const placed = await placedRead
      if (abort.signal.aborted) return
      setState({
        status: 'done',
        read,
        years: bestPerYear(framesOverPoint(read.frames, lon, lat)),
        placed: new Map(placed.items.map((p) => [p.frameId, p])),
        placedError: abort.signal.aborted ? null : placed.error,
      })
    } catch (e) {
      if (abort.signal.aborted) return
      setState({ status: 'error', error: e instanceof Error ? e.message : String(e) })
    }
  }, [])

  // Leaving a point (or the page) aborts the read for it; a read already started for the new point stays.
  useEffect(
    () => () => {
      if (controller.current?.key === key) controller.current.abort.abort()
    },
    [key],
  )

  const state: AirphotoReadState = held.key === key ? held.state : { status: 'idle' }
  return { state, load }
}

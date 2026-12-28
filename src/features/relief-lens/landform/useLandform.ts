import { useCallback, useEffect, useState } from 'react'
import {
  LANDFORM_WINDOW_RADIUS_METERS,
  measureLandform,
  type LandformResult,
} from '@pgmaps/geo-toolkit/terrain/landform'
import { readGround } from '../ground'
import type { LandformCardState } from './LandformCard'
import { landformRecordsCover, readLandformRecords, type LandformRecordRead } from './records'

type Place = { lng: number; lat: number }
interface Answer {
  key: string
  result?: LandformResult
  failed?: boolean
  reads: LandformRecordRead[]
}

/** The shape of the ground at a point and the public records near it; a new point cancels the last one's reads. */
export function useLandform(point: Place | null): {
  state: LandformCardState
  reads: LandformRecordRead[]
  covered: boolean
  retry: () => void
} {
  const [tries, setTries] = useState(0)
  const [answer, setAnswer] = useState<Answer | null>(null)
  const key = point ? `${point.lng},${point.lat},${tries}` : null
  useEffect(() => {
    if (!key) return
    const [lng, lat] = key.split(',').map(Number)
    const controller = new AbortController()
    const { signal } = controller
    const add = (change: (now: Answer) => Answer) =>
      !signal.aborted && setAnswer((now) => change(now?.key === key ? now : { key, reads: [] }))
    readGround([lng, lat], LANDFORM_WINDOW_RADIUS_METERS, { signal })
      .then(
        (window): LandformResult => (window ? measureLandform(window, { lngLat: [lng, lat] }) : { status: 'no-data' }),
      )
      .then(
        (result) => add((now) => ({ ...now, result })),
        () => add((now) => ({ ...now, failed: true })),
      )
    readLandformRecords([lng, lat], {
      fetch: (...request) => fetch(...request),
      signal,
      onRead: (read) => add((now) => ({ ...now, reads: [...now.reads, read] })),
    }).catch(() => undefined)
    return () => controller.abort()
  }, [key])

  const now = answer?.key === key ? answer : null
  return {
    state: !point
      ? { status: 'idle' }
      : now?.result
        ? { status: 'ready', result: now.result }
        : now?.failed
          ? { status: 'error', message: 'The heights here could not be read. Check the connection and try again.' }
          : { status: 'loading' },
    reads: now?.reads ?? [],
    covered: !point || landformRecordsCover([point.lng, point.lat]),
    retry: useCallback(() => setTries((count) => count + 1), []),
  }
}

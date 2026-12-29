import { useEffect, useMemo, useState } from 'react'
import {
  hoursUrl,
  readLibraryHours,
  readTimes,
  timesRequest,
  type PlaceHours,
  type RoomTimes,
} from '@/pages/dev-indoor-maps/libraryFeed'
import {
  currentStudyTimes,
  refreshStudyTimes,
  studyRefreshDelay,
  studyAvailability,
  studyRooms,
} from '@/pages/dev-indoor-maps/studyRooms.ts'

import { useStudyVisit } from '@/pages/dev-indoor-maps/useStudyVisit'
import { useMinute } from '@/pages/dev-indoor-maps/useMinute'
const LIMIT = 20_000
/** Kept while the app runs, so that opening the list again does not ask the library again. */
let kept: { times?: RoomTimes; hours?: PlaceHours[] } = {}

async function ask(url: string, signal: AbortSignal, request?: RequestInit): Promise<unknown> {
  const answer = await fetch(url, { ...request, signal, credentials: 'omit' })
  if (!answer.ok) throw Error('The library’s booking site did not answer.')
  return answer.json()
}
async function readRooms(signal: AbortSignal): Promise<RoomTimes> {
  const at = new Date()
  const { url, from, to, ...request } = timesRequest(at)
  const ids = studyRooms.map(({ id }) => id)
  return { read: at.toISOString(), from, to, rooms: readTimes(await ask(url, signal, request), ids) }
}

/**
 * When the Library's study rooms are free, and its hours, asked for again every five minutes while something shows
 * them. The library answers an app itself. Only another website's page needs `scripts/library-worker` between them.
 */
export function useStudyTimes(active: boolean, dark = false, search?: string) {
  const [{ times, hours }, keep] = useState(kept)
  const [failed, fail] = useState(false)
  const [attempt, again] = useState(0)
  const instant = useMinute(active)
  useEffect(() => {
    if (!active) return
    const request = new AbortController()
    let closed = false
    let limit: ReturnType<typeof setTimeout> | undefined
    async function read() {
      limit = setTimeout(() => request.abort(), LIMIT)
      const [rooms, places] = await Promise.allSettled([
        readRooms(request.signal),
        kept.hours ?? ask(hoursUrl(3), request.signal).then(readLibraryHours),
      ])
      clearTimeout(limit)
      if (closed) return
      kept = {
        times: rooms.status === 'fulfilled' ? rooms.value : kept.times,
        hours: places.status === 'fulfilled' ? places.value : kept.hours,
      }
      keep(kept)
      fail(rooms.status === 'rejected')
      next = setTimeout(() => again((n) => n + 1), refreshStudyTimes)
    }
    const now = Date.now()
    const current = currentStudyTimes(kept.times, now)
    let next = setTimeout(() => void read(), studyRefreshDelay(current?.read, now))
    return () => {
      closed = true
      clearTimeout(next)
      clearTimeout(limit)
      request.abort()
    }
  }, [active, attempt])
  const room = useMemo(() => {
    const availability = studyAvailability(times, hours, instant)
    return {
      ...availability,
      failed: !availability.times && (failed || availability.stale),
      retry: () => again((n) => n + 1),
    }
  }, [times, hours, failed, instant])
  const selection = useStudyVisit(room, active, dark, search)
  return { ...room, ...selection }
}
export type StudyTimes = ReturnType<typeof useStudyTimes>

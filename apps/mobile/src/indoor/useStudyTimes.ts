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
  campusClock,
  libraryPlaces,
  openAt,
  opensNext,
  roomStatus,
  studyRooms,
} from '@/pages/dev-indoor-maps/studyRooms.ts'

const FRESH = 5 * 60_000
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
export function useStudyTimes(active: boolean) {
  const [{ times, hours }, keep] = useState(kept)
  const [failed, fail] = useState(false)
  const [attempt, again] = useState(0)
  const [minute, tick] = useState(() => Date.now())
  useEffect(() => {
    if (!active) return
    const timer = setInterval(() => tick(Date.now()), 60_000)
    return () => clearInterval(timer)
  }, [active])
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
      tick(Date.now())
      next = setTimeout(() => again((n) => n + 1), FRESH)
    }
    const age = kept.times ? Date.now() - Date.parse(kept.times.read) : Infinity
    let next = setTimeout(() => void read(), Math.max(0, FRESH - age))
    return () => {
      closed = true
      clearTimeout(next)
      clearTimeout(limit)
      request.abort()
    }
  }, [active, attempt])
  return useMemo(() => {
    const now = campusClock(new Date(minute))
    const library = hours?.find(({ id }) => id === libraryPlaces.library)
    return {
      times,
      hours,
      now,
      failed: failed && !times,
      open: openAt(library, now),
      opens: opensNext(library, now),
      status: (id: number) => roomStatus(times?.rooms[id], now),
      retry: () => again((n) => n + 1),
    }
  }, [times, hours, failed, minute])
}
export type StudyTimes = ReturnType<typeof useStudyTimes>

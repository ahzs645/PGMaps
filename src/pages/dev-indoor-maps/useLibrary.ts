import { useEffect, useMemo } from 'react'
import { useRead } from '@/lib/state/web/hooks'
import { libraryHoursAtom, libraryHoursIdle, roomTimesAtom, roomTimesIdle, roomTimesUrl } from './state/library'
import { useStudyVisit } from './useStudyVisit'
import { refreshStudyTimes, studyRefreshDelay, studyAvailability } from './studyRooms'
import { useMinute } from './useMinute'

/** The study rooms' free times, asked for again every five minutes while something shows them. */
export function useRoomTimes(active = true) {
  const times = useRead(active ? roomTimesAtom : roomTimesIdle)
  const hours = useRead(active ? libraryHoursAtom : libraryHoursIdle).data
  const instant = useMinute(active)
  const { retry, data, loading, error } = times
  const read = data?.read
  useEffect(() => {
    if (!active || !roomTimesUrl || loading) return
    // A cached read may already be old. A failed request must not start a retry loop.
    const wait = error || !read ? refreshStudyTimes : studyRefreshDelay(read, Date.now())
    const timer = setTimeout(retry, Math.max(wait, 15_000))
    return () => clearTimeout(timer)
  }, [active, read, retry, loading, error])
  return useMemo(
    () => ({ ...studyAvailability(data, hours, instant), error, retry }),
    [data, hours, instant, error, retry],
  )
}

/** A single feed, minute and set of filters supplies the panel and the map. */
export function useStudyPanel(active: boolean, dark: boolean, search?: string) {
  const room = useRoomTimes(active)
  const selection = useStudyVisit(room, active, dark, search)
  return { ...room, ...selection }
}

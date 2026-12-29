import { useEffect, useMemo } from 'react'
import { useRead } from '@/lib/state/web/hooks'
import { libraryHoursAtom, roomTimesAtom, roomTimesIdle } from './state/library'
import { studyMap } from './studyMap'
import { campusClock, libraryPlaces, openAt, opensNext, roomStatus, type RoomStatus } from './studyRooms'
import { useMinute } from './useMinute'

const FRESH = 5 * 60_000

/** The study rooms' free times, asked for again every five minutes while something shows them. */
export function useRoomTimes() {
  const times = useRead(roomTimesAtom)
  const hours = useRead(libraryHoursAtom).data
  const now = campusClock(useMinute(true))
  const { retry, data } = times
  const read = data?.read
  useEffect(() => {
    // One kept from earlier may already be old.
    const wait = read ? Math.max(0, Date.parse(read) + FRESH - Date.now()) : FRESH
    const timer = setTimeout(retry, Math.max(wait, 15_000))
    return () => clearTimeout(timer)
  }, [read, retry, now])
  return useMemo(() => {
    const library = hours?.find(({ id }) => id === libraryPlaces.library)
    return {
      ...times,
      now,
      open: openAt(library, now),
      opens: opensNext(library, now),
      status: (id: number): RoomStatus => roomStatus(times.data?.rooms[id], now),
    }
  }, [times, now, hours])
}

/** The study rooms on the map: a colour for each, and its name with when it is free. */
export function useStudyMap(active: boolean, dark: boolean) {
  const { data } = useRead(active ? roomTimesAtom : roomTimesIdle)
  const now = campusClock(useMinute(active))
  return useMemo(() => (active ? studyMap(data, now, dark) : undefined), [active, dark, data, now])
}

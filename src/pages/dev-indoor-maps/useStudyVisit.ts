import { useMemo, useState } from 'react'
import { readStudyLink, studyVisit, type StudyAvailability } from './studyRooms.ts'
import { studyMap } from './studyMap'

const defaults = { large: false, accessible: false, after: 0, duration: 0 }

/** Keep one selection while switching between the study list, room details and the floor map. */
export function useStudyVisit(availability: StudyAvailability, active: boolean, dark: boolean, search?: string) {
  const [options, setOptions] = useState(() => ({
    ...defaults,
    ...(search && readStudyLink(new URLSearchParams(search))),
  }))
  const change = (patch: Partial<typeof defaults>) =>
    setOptions((current) => ({ ...current, ...patch, ...(patch.duration === 0 ? { after: 0 } : {}) }))
  const visit = useMemo(() => studyVisit(availability, options), [availability, options])
  const map = useMemo(() => (active ? studyMap(visit, dark) : undefined), [visit, active, dark])
  return { visit, options, change, map }
}

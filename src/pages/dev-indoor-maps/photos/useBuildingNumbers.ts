import { useState } from 'react'
import { useAtom } from '@effect/atom-react'
import { labelsOffAtom } from '../state/mapLabels'

/** Whether the building numbers are on the map: one answer for the campus map and the photo map, kept in this browser. */
export function useBuildingNumbers(): [boolean, (on: boolean) => void] {
  const [off, setOff] = useAtom(labelsOffAtom)
  return [
    !off.has('buildings'),
    (on) => {
      const next = new Set(off)
      if (on) next.delete('buildings')
      else next.add('buildings')
      setOff(next)
    },
  ]
}

const NAMES = 'pgmaps-photo-building-names'
/** Whether the photo map has every building's name beside its number, or only that under the pointer. */
export function useBuildingNames(): [boolean, (on: boolean) => void] {
  const [on, setOn] = useState(() => {
    try {
      return localStorage.getItem(NAMES) === 'on'
    } catch {
      return false
    }
  })
  return [
    on,
    (next) => {
      setOn(next)
      try {
        if (next) localStorage.setItem(NAMES, 'on')
        else localStorage.removeItem(NAMES)
      } catch {
        // It still holds until the page is left.
      }
    },
  ]
}

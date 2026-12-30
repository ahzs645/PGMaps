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

/** A switch that is remembered in this browser under `key` once it is not as it was at first. */
function useKeptSwitch(key: string, first: boolean): [boolean, (on: boolean) => void] {
  const [on, setOn] = useState(() => {
    try {
      const kept = localStorage.getItem(key)
      return kept ? kept === 'on' : first
    } catch {
      return first
    }
  })
  return [
    on,
    (next) => {
      setOn(next)
      try {
        if (next === first) localStorage.removeItem(key)
        else localStorage.setItem(key, next ? 'on' : 'off')
      } catch {
        // It still holds until the page is left.
      }
    },
  ]
}
/** Whether the photo map has every building's name beside its number, or only that under the pointer. */
export const useBuildingNames = () => useKeptSwitch('pgmaps-photo-building-names', false)
/** Whether the photo map draws the rooms of a photo's floor. */
export const useFloorRooms = () => useKeptSwitch('pgmaps-photo-floor-rooms', true)

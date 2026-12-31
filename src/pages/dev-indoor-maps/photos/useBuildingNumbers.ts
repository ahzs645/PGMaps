import { useAtom } from '@effect/atom-react'
import { labelsOffAtom } from '../state/mapLabels'
import { useKeptSwitch } from '../useKeptSwitch'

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

/** Whether the photo map has every building's name beside its number, or only that under the pointer. */
export const useBuildingNames = () => useKeptSwitch('pgmaps-photo-building-names', false)
/** Whether the photo map draws the rooms of a photo's floor. */
export const useFloorRooms = () => useKeptSwitch('pgmaps-photo-floor-rooms', true)

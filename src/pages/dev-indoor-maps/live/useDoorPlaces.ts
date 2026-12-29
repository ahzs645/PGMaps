import { useMemo } from 'react'
import { notAsked } from '@/lib/state/reads'
import { useRead } from '@/lib/state/web/hooks'
import type { CampusStats } from '../campusStatsTypes'
import { panelOpenings, type Opening } from '../doorOpenings'
import { capital } from '../doorPlaces'
import type { Storey } from '../mapFloors'
import { accessPlacesAtom, accessPlacesIdle } from '../state/access'
import { interiorAtom } from '../state/web'
import type { readFacilityFloors } from '../visitorFloors'
import type { LiveBuilding } from './buildings'
import type { LiveDoorPlace } from './simulate'

export type LiveDoorSpot = LiveDoorPlace & { opening?: Opening }
const idle = notAsked<ReturnType<typeof readFacilityFloors>, Error>('indoor-maps:live-door-plans-idle')

/** A building's doors: those on the walking network, or the ones in the plans of a building that has few there. */
export function useDoorPlaces(active: boolean, stats: CampusStats, { venue, floors }: LiveBuilding) {
  const network = useRead(active && venue === 'main' ? accessPlacesAtom : accessPlacesIdle)
  const plans = useRead(active && venue !== 'main' ? interiorAtom : idle)
  const doors = useMemo((): LiveDoorSpot[] | undefined => {
    if (venue === 'main')
      return (
        network.data &&
        [...network.data.spots.values()]
          .filter(({ floor }) => floors.includes(floor))
          .map(({ key, label, floor, at, kind }) => ({
            key,
            label: capital(label),
            storey: floor,
            at: [at[0], at[1]],
            outside: kind === 'entrance',
          }))
      )
    const exits = stats.targets('exit')
    return plans.data?.buildings
      .flatMap((building) => building.floors)
      .filter(({ id }) => floors.includes(id as Storey))
      .flatMap(({ id, doors }) =>
        panelOpenings(doors).map((opening, i): LiveDoorSpot => {
          const [[ax, az], [bx, bz]] = opening
          const at: [number, number] = [(ax + bx) / 2, (az + bz) / 2]
          const outside = exits.some((e) => e.storey === id && Math.hypot(e.at[0] - at[0], e.at[1] - at[1]) < 3)
          return {
            key: `${id}/door/${i}`,
            label: `${outside ? 'Entrance' : 'Door'} ${i + 1}`,
            storey: id as Storey,
            at,
            outside,
            opening,
          }
        }),
      )
  }, [venue, floors, stats, network.data, plans.data])
  return { doors, error: network.error ?? plans.error }
}

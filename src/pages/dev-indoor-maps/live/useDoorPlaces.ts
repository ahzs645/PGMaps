import { useMemo } from 'react'
import { notAsked } from '@/lib/state/reads'
import { useRead } from '@/lib/state/web/hooks'
import type { Floor } from '../campus'
import type { CampusStats } from '../campusStatsTypes'
import { mainDoorways, panelOpenings, type Doorway } from '../doorOpenings'
import { fallbackGround, storeyElevation, type Storey } from '../mapFloors'
import { accessPlacesAtom, accessPlacesIdle } from '../state/access'
import { floorAtom } from '../state/web'
import type { LiveBuilding } from './buildings'
import { doorsOf, type LiveDoorSpot } from './doorsOf'
import { useFacilityPlans } from './useFloorScene'

const idle = notAsked<never, Error>('indoor-maps:live-doors-idle')

type Drawing = Parameters<typeof mainDoorways>[0]
const known = new WeakMap<Drawing, readonly Doorway[]>()
/** The doorways of one floor of the main building, once they are wanted and here. */
function useDoorways(storey: Storey | undefined, wanted: boolean): readonly Doorway[] | undefined {
  const drawing: Drawing | undefined = useRead(wanted && storey ? floorAtom(storey as Floor) : idle).data
  return useMemo(() => {
    if (!drawing || !storey) return undefined
    const list = known.get(drawing) ?? mainDoorways(drawing, fallbackGround.base - storeyElevation(storey))
    known.set(drawing, list)
    return list
  }, [drawing, storey])
}

/**
 * A building's doors: those on the walking network, or the ones in the plans of a building that has few there.
 * `only` is the one floor whose doors are wanted. The entrances of the others come with them.
 */
export function useDoorPlaces(active: boolean, stats: CampusStats, { venue, floors }: LiveBuilding, only?: Storey) {
  const main = venue === 'main'
  const network = useRead(active && main ? accessPlacesAtom : accessPlacesIdle)
  const plans = useFacilityPlans(active && !main)
  const wants = (floor: Storey | undefined) => active && main && (!only || floor === only)
  // No building has more than five.
  const drawn = [
    useDoorways(floors[0], wants(floors[0])),
    useDoorways(floors[1], wants(floors[1])),
    useDoorways(floors[2], wants(floors[2])),
    useDoorways(floors[3], wants(floors[3])),
    useDoorways(floors[4], wants(floors[4])),
  ]
  const doors = useMemo((): LiveDoorSpot[] | undefined => {
    if (main) {
      if (!network.data) return undefined
      const doorways = new Map(floors.flatMap((floor, i) => (drawn[i] ? [[floor as string, drawn[i]]] : [])))
      return doorsOf(
        [...network.data.spots.values()].filter(({ floor }) => floors.includes(floor)),
        doorways,
      )
    }
    const exits = stats.targets('exit')
    return plans.data?.buildings
      .flatMap((building) => building.floors)
      .filter(({ id }) => floors.includes(id as Storey))
      .flatMap(({ id, doors }) =>
        panelOpenings(doors).map((line, i): LiveDoorSpot => {
          const [[ax, az], [bx, bz]] = line
          const at: [number, number] = [(ax + bx) / 2, (az + bz) / 2]
          const outside = exits.some((e) => e.storey === id && Math.hypot(e.at[0] - at[0], e.at[1] - at[1]) < 3)
          return {
            key: `${id}/door/${i}`,
            label: `${outside ? 'Entrance' : 'Door'} ${i + 1}`,
            storey: id as Storey,
            at,
            outside,
            doorway: { line, sill: 0 },
          }
        }),
      )
    // eslint-disable-next-line react-hooks/exhaustive-deps -- a new list every time, of the same doorways
  }, [main, floors, stats, network.data, plans.data, ...drawn])
  /** Whether every door that is wanted is here, to count them. */
  const all = !!doors && (!main || floors.every((floor, i) => !wants(floor) || !!drawn[i]))
  return { doors, all, error: network.error ?? plans.error }
}

import { useMemo } from 'react'
import { notAsked } from '@/lib/state/reads'
import { useRead } from '@/lib/state/web/hooks'
import type { Campus, Floor } from '../campus'
import type { FacilityLevel } from '../facilityRoutes'
import {
  facilityFloorScene,
  mainFloorScene,
  venueOf,
  type DoorDisplay,
  type FloorScene,
  type Frame,
  type Storey,
} from '../mapFloors'
import { floorAtom, interiorAtom } from '../state/web'
import type { readFacilityFloors } from '../visitorFloors'

const noFloor = notAsked<Parameters<typeof mainFloorScene>[1], Error>('indoor-maps:live-floor-idle')
const noPlans = notAsked<ReturnType<typeof readFacilityFloors>, Error>('indoor-maps:live-plans-idle')

/** The plans of the Sport Centre and the Forestry Lab, once something needs them. */
export const useFacilityPlans = (wanted: boolean) => useRead(wanted ? interiorAtom : noPlans)

export interface ScenePlan {
  campus: Campus
  frame: Frame
  dark: boolean
  doors: DoorDisplay
}
/** The drawing of one floor of any building. Nothing is asked for until it is wanted. */
export function useFloorScene(
  storey: Storey | undefined,
  wanted: boolean,
  { campus, frame, dark, doors }: ScenePlan,
): { scene: FloorScene | undefined; error: string | undefined } {
  const main = !!storey && venueOf(storey) === 'main'
  const own = useRead(wanted && main ? floorAtom(storey as Floor) : noFloor)
  const plans = useFacilityPlans(wanted && !!storey && !main)
  const drawing = own.data
  const plan = main ? undefined : plans.data?.buildings.flatMap((b) => b.floors).find(({ id }) => id === storey)
  const scene = useMemo(() => {
    if (plan) return facilityFloorScene(storey as FacilityLevel, plan, frame, dark, doors)
    return drawing && main ? mainFloorScene(storey as Floor, drawing, campus.directory, frame, dark, doors) : undefined
  }, [storey, main, plan, drawing, campus, frame, dark, doors])
  return { scene, error: main ? own.error : plans.error }
}

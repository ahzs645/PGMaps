/** The doors of the walking network that the drawings have, each with the doorway it stands in. No DOM. */
import type { Doorway } from '../doorOpenings'
import { capital, openingOf, type DoorSpot } from '../doorPlaces'
import type { LiveDoorPlace } from './simulate'

export type LiveDoorSpot = LiveDoorPlace & { doorway?: Doorway }

/**
 * One door for each doorway. The network also has a place for each room in the open, such as the bays of the Library,
 * and those have no door. Until a floor's drawing is here, only its entrances are known to be doors.
 */
export function doorsOf(spots: Iterable<DoorSpot>, doorways: ReadonlyMap<string, readonly Doorway[]>): LiveDoorSpot[] {
  const floors = new Map(
    [...doorways].map(([floor, list]) => [floor, new Map(list.map((doorway) => [doorway.line, doorway]))]),
  )
  const taken = new Set<Doorway>()
  return [...spots].flatMap((spot): LiveDoorSpot[] => {
    const own = floors.get(spot.floor)
    const line = own && openingOf([...own.keys()], spot)
    const doorway = line && own.get(line)
    const outside = spot.kind === 'entrance'
    if (doorway ? taken.has(doorway) : !outside) return []
    if (doorway) taken.add(doorway)
    const { key, label, floor: storey, at } = spot
    return [{ key, label: capital(label), storey, at: [at[0], at[1]], outside, doorway }]
  })
}

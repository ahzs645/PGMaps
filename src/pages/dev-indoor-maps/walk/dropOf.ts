/** How far the outdoors goes down at each door of a floor, for `outdoorsDrop.ts`. No DOM and no map. */
import { campusShells, doorStep } from '../closedBuildings'
import heights from '../door-heights.json'
import { wallDoors } from '../exteriorDoors'
import { venueOf, type Storey } from '../mapFloors'
import type { Walking } from '../walking'
import type { OutdoorsDrop } from './outdoorsDrop'
import { outdoorsDrop } from './storeys'
import { campusSpot } from './venueFrames'

/** Floor 1 is this far over the ground at most of its doors. */
const FIRST = -0.5

export function dropOf(network: Walking, floor: Storey): OutdoorsDrop {
  const venue = venueOf(floor)
  const doors = wallDoors(network, campusShells).doors.filter(({ storey }) => storey === floor)
  // The model's other doors on the ground.
  const leaves = floor === '1' ? heights.leaves : []
  return {
    usual: floor === '1' ? FIRST : outdoorsDrop(floor),
    doors: [
      ...doors.map((door) => ({ at: door.at, step: doorStep(door) })),
      ...leaves.map(({ at: [a, b, c, d], lift }) => ({ at: [(a + b) / 2, (c + d) / 2] as const, step: lift })),
    ].map(({ at, step }) => [...campusSpot(venue, at), outdoorsDrop(floor, ...at) + step]),
  }
}

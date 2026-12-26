import { standingPlaces } from './outdoorPieces'
import type { XY } from './solids'
import grounds from './standing-grounds.json'

/** Metres in a degree at the campus. */
const [EAST, NORTH] = [65600, 111250]
/** Further from a light than this, its ground says little. */
const BESIDE = 20
/** The most that the ground is likely to rise or fall in that. */
const LIKELY = 5

/** The surveyed height under the closest light, step or bench, if one is near. */
export function groundBeside([lng, lat]: XY): number | undefined {
  let [least, height]: [number, number | undefined] = [BESIDE, undefined]
  standingPlaces.forEach((at, i) => {
    const metres = Math.hypot((at[0] - lng) * EAST, (at[1] - lat) * NORTH)
    if (metres < least) [least, height] = [metres, grounds[i]]
  })
  return height
}

/** While the map loads, its ground can be read many metres off. Then what was surveyed beside it is closer. */
export const likelyGround = (read: number | undefined, beside: number | undefined) =>
  beside === undefined || (read !== undefined && Math.abs(read - beside) < LIKELY) ? read : beside

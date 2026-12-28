/**
 * How far the outdoors goes down for someone inside. The drawing's floors and the real ground do not meet at the doors:
 * Floor 1 is half a metre over it, Floor 2 on the west side as much under it. Whoever comes to a door finds the ground
 * level with their floor, and it glides from one door's height to the next one's on the way. No DOM and no map.
 */
export interface OutdoorsDrop {
  /** Far from any door. */
  usual: number
  /** East and south in the campus's metres, and how far it goes down there. */
  doors: [east: number, south: number, drop: number][]
}

/** A door this far off counts as much as the usual height, in metres. */
const FAR = 25

/** How far it goes down for a viewer at a place. */
export function dropAt({ usual, doors }: OutdoorsDrop, east: number, south: number) {
  let all = 1 / FAR ** 4
  let sum = usual * all
  for (const [x, z, drop] of doors) {
    const share = 1 / ((x - east) ** 2 + (z - south) ** 2 + 1) ** 2
    all += share
    sum += share * drop
  }
  return sum / all
}

/**
 * The doors of the Sport Centre and the Forestry Laboratory besides the two that directions use, from the
 * buildings' drawings. Where each one leads and what was seen of it is in docs/indoor-maps.md. No DOM and no map.
 */
import type { FacilityLevel } from './facilityRoutes'
import type { XY } from './walking'

export interface FacilityDoor {
  /** The level first, as for the doors that directions use. */
  id: string
  level: FacilityLevel
  /** Metres on the level's plan: a place indoors in front of the door, and its middle in the wall. */
  inside: XY
  sill: XY
  /** Only a way out, or a door for staff: it is drawn, and nobody is led in by it. */
  exit?: true
  /** Metres over the level, on the landing of a stair. */
  up?: number
}

export const facilityDoors: readonly FacilityDoor[] = [
  // The lobby's south end has the same two pairs as its main entrance.
  { id: '14-2 south lobby', level: '14-2', inside: [2.7, 69.4], sill: [4.57, 69.89] },
  { id: '14-2 offices', level: '14-2', inside: [18.2, 70.1], sill: [17.8, 71.6] },
  { id: '14-2 clinic', level: '14-2', inside: [39.2, 55.5], sill: [39.6, 54] },
  { id: '14-2 clinic south', level: '14-2', inside: [35, 73.7], sill: [34.6, 75.2] },
  { id: '14-2 training', level: '14-2', inside: [28.1, 46.8], sill: [29.6, 47], exit: true },
  { id: '14-2 terrace', level: '14-2', inside: [-15.5, 48.9], sill: [-17, 48.5], exit: true },
  { id: '14-2 terrace south', level: '14-2', inside: [-17.4, 56.2], sill: [-18.9, 55.8], exit: true },
  { id: '14-2 west stair', level: '14-2', inside: [-13.5, 38.4], sill: [-15, 38.4], exit: true },
  { id: '14-1 field house stair', level: '14-1', inside: [-70.6, 4.8], sill: [-72.1, 4.8], exit: true },
  // At the turn of the stair, on the higher ground there.
  { id: '14-1 gymnasium stair', level: '14-1', inside: [45.9, 8.8], sill: [47.4, 8.8], exit: true, up: 8 / 3 },
  { id: '14-1 gymnasium', level: '14-1', inside: [42.8, -3], sill: [44.3, -3], exit: true },
  { id: '11-1 west', level: '11-1', inside: [0.55, -15.4], sill: [0.55, -16.9] },
  { id: '11-1 yard', level: '11-1', inside: [8.4, 9.7], sill: [9.9, 9.7], exit: true },
]

/** The three buildings of the live view: their floors, where they start and how they lie. No DOM and no map. */
import type { Storey, Venue } from '../indoorLevels'

export interface LiveBuilding {
  id: string
  venue: Venue
  label: string
  name: string
  /** Lowest first. */
  floors: readonly Storey[]
  start: Storey
  /** The drawings' own metres: x to the right and z down the plan. */
  x: readonly [number, number]
  z: readonly [number, number]
  /** The map's bearing with the plan the right way up. */
  plan: number
  /** The bearing across a wide screen, and up a tall one. */
  across: number
  up: number
  /** Metres between floors that are apart: enough for one to clear the next. */
  gap: number
  /** Metres round a scenario's place that it reaches. */
  reach: number
}
export const buildings: readonly LiveBuilding[] = [
  {
    id: 'main',
    venue: 'main',
    label: 'Main building',
    name: 'UNBC main building',
    floors: ['B', '1', '2', '3', '4'],
    start: '1',
    x: [-79, 88],
    z: [-198, 178],
    plan: 0,
    across: -75,
    up: 12,
    gap: 62,
    reach: 55,
  },
  {
    id: 'sport',
    venue: '14',
    label: 'Sport Centre',
    name: 'Northern Sport Centre',
    floors: ['14-1', '14-2', '14-3'],
    start: '14-2',
    x: [-72, 53],
    z: [-44, 76],
    plan: 73,
    across: -17,
    up: -17,
    gap: 46,
    reach: 32,
  },
  {
    id: 'lab',
    venue: '11',
    label: 'Forestry Lab',
    name: 'Enhanced Forestry Laboratory',
    floors: ['11-1', '11-2'],
    start: '11-1',
    x: [-14.4, 10],
    z: [-16.8, 20.6],
    plan: -76,
    across: 14,
    up: -76,
    gap: 20,
    reach: 11,
  },
]
export const middleOf = ({ x, z }: LiveBuilding) => [(x[0] + x[1]) / 2, (z[0] + z[1]) / 2] as const

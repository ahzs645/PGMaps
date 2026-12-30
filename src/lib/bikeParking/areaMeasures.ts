import { blockMeasures } from '@/lib/areaMeasures/areaMeasures'
import type { CityAccess } from '@/lib/cityAccess/types'
import { BIKE_PARKING_MEASURES, LONGEST_RIDE } from './areaMeasureSet'
import type { BikeParking } from './types'

/** Rides to the first sites of each centre by block and dissemination area, for the labs. */
export function bikeParkingMeasures(
  city: BikeParking,
  /** Minutes from each block to each centre by its id, below zero where none is reached. */
  minutes: Record<string, number[]>,
  blocks: CityAccess['blocks'],
) {
  const rides = Object.fromEntries(
    city.centres.map(({ id }) => [
      id,
      minutes[id].map((value) => (value < 0 ? LONGEST_RIDE : Math.min(value, LONGEST_RIDE))),
    ]),
  )
  const nearest = blocks.id.map((_, i) => Math.min(...Object.values(rides).map((column) => column[i])))
  return blockMeasures(
    BIKE_PARKING_MEASURES,
    { place: city.name, release: city.release },
    blocks,
    Object.fromEntries(Object.entries({ nearest, ...rides }).map(([key, values]) => [key, { values, digits: 1 }])),
  )
}

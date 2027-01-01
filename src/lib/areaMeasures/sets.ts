import type { BoundarySource, RegionLevel } from '@/lib/studyArea/types'
import { BIKE_PARKING_MEASURES } from '@/lib/bikeParking/areaMeasureSet'
import { CITY_ACCESS_MEASURES } from '@/lib/cityAccess/areaMeasureSet'
import { SIDEWALK_MEASURES } from '@/lib/sidewalks/areaMeasureSet'
import { TREE_MEASURES } from '@/lib/treeChange/areaMeasureSet'
import type { AreaMeasureSet } from './areaMeasures'

/** Every page whose figures the labs can use. A new set goes last: shared links count places. */
export const AREA_MEASURE_SETS: readonly AreaMeasureSet[] = [
  CITY_ACCESS_MEASURES,
  SIDEWALK_MEASURES,
  TREE_MEASURES,
  BIKE_PARKING_MEASURES,
]

export const areaMeasureSetsFor = (source: BoundarySource, level: RegionLevel) =>
  AREA_MEASURE_SETS.filter((set) => set.boundarySource === source && set.boundaryLevels.includes(level))

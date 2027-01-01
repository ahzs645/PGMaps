import type { FigureTarget } from '../campusStatsLink'
import type { CampusStats, StatProfile } from '../campusStatsTypes'
import type { DistanceClasses, Spread } from '../campusStatsView'

/** The active walk settings and the same measured rooms and colours used by the map. */
export interface FigureProps {
  stats: CampusStats
  target: FigureTarget
  profile: StatProfile
  spread: Spread
  classes: DistanceClasses
}

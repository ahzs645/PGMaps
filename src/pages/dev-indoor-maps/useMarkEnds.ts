import { useCallback } from 'react'
import { notAsked } from '@/lib/state/reads'
import { useRead } from '@/lib/state/web/hooks'
import type { Destination } from './campusJourney'
import { markKinds, type CampusMark } from './campusMarks'
import type { CampusStats } from './campusStatsTypes'
import { facilityPlace } from './facilityRoutes'
import { venueOf } from './mapFloors'
import type { Campus, Floor } from './campus'
import { campusStatsAtom } from './state/stats'
import type { Walking } from './walking'

const idle = notAsked<CampusStats, Error>('indoor-maps:mark-ends-idle')

/** Where directions to a mark stop, and how much further it is when that is not its own room. */
export interface MarkEnd {
  place: Destination
  metres?: number
}

/** Its own room when directions reach that, otherwise the listed place with the shortest walk to it on its floor. */
export function markEnd(
  mark: CampusMark,
  { directory, network }: Pick<Campus, 'directory'> & { network: Walking },
  stats?: CampusStats,
): MarkEnd | undefined {
  const { floor, room } = mark
  if (markKinds[mark.kind].avoid) return undefined
  const own = room && (venueOf(floor) === 'main' ? directory.pick(room, floor as Floor) : facilityPlace(network, room))
  if (own) return { place: own }
  const near = stats?.closest({ storey: floor, at: mark.at }, 'walk')
  const place = near && (directory.get(near.place.key) ?? facilityPlace(network, near.place.number ?? near.place.key))
  return place && { place, metres: near.metres }
}

/** `markEnd` with the walking network behind it, which is read once `open`. */
export function useMarkEnds(open: boolean, campus: Parameters<typeof markEnd>[1]) {
  const { data, loading } = useRead(open ? campusStatsAtom : idle)
  const endOf = useCallback((mark: CampusMark) => markEnd(mark, campus, data), [campus, data])
  return { endOf, waiting: open && loading }
}

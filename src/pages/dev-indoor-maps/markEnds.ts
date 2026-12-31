/** Where directions to a mark lead, on the web and in PGMaps Field. No DOM. */
import type { Campus, Floor } from './campus'
import { indoors, type Destination } from './campusJourney'
import { noDirections, onFloor, type CampusMark } from './campusMarks'
import type { CampusStats, StatPlace } from './campusStatsTypes'
import { facilityPlace } from './facilityRoutes'
import { venueOf } from './mapFloors'
import { placeNumber } from './offices'
import type { Stop, Walking, XY } from './walking'

/** Where directions to a mark stop, and how much further it is when that is not its own room. */
export interface MarkEnd {
  place: Destination
  metres?: number
}

/** Further than this from every path, a mark outdoors has no directions. */
const OFF_PATH = 40
/** The nearest spot of the walking paths. The last stretch is over open ground, in a straight line. */
function pathEnd(network: Walking, at: XY): MarkEnd | undefined {
  const { x_m_per_degree: mx, y_m_per_degree: my } = network.walks.projection
  let best: { place: Stop; metres: number } | undefined
  for (const { id } of network.walks.edges) {
    const place = network.onEdge(id, at)
    const metres = Math.hypot((place.coordinate[0] - at[0]) * mx, (place.coordinate[1] - at[1]) * my)
    if (metres <= OFF_PATH && metres < (best?.metres ?? Infinity)) best = { place, metres }
  }
  // Its path is what people know it by, not that it is a point of it.
  return best && { ...best, place: { ...best.place, name: best.place.name.split(' · ')[0] } }
}

type Listed = Pick<Campus, 'directory'> & { network: Walking }
/** A place of the walking figures as directions know it. Lifts and stairs are not in the directory. */
export const listedPlace = (
  { directory, network }: Listed,
  { key, number, storey }: Pick<StatPlace, 'key' | 'number' | 'storey'>,
): Destination | undefined =>
  directory.get(key) ??
  facilityPlace(network, number ?? key) ??
  (number && venueOf(storey) === 'main' ? directory.pick(number, storey as Floor) : undefined)

/** What a mark's card says of where its directions stop. */
export const endText = ({ place, metres }: MarkEnd) =>
  `Directions end at ${indoors(place) ? placeNumber(place) : place.name}` +
  (metres === undefined ? '.' : `, about ${Math.max(1, Math.round(metres))} m from it.`)

/** Its own room when directions reach that, otherwise the listed place with the shortest walk to it on its floor. */
export function markEnd(mark: CampusMark, { directory, network }: Listed, stats?: CampusStats): MarkEnd | undefined {
  if (noDirections(mark.kind)) return undefined
  if (!onFloor(mark)) return pathEnd(network, mark.at)
  const { floor, room } = mark
  const own = room && (venueOf(floor) === 'main' ? directory.pick(room, floor as Floor) : facilityPlace(network, room))
  if (own) return { place: own }
  const near = stats?.closest({ storey: floor, at: mark.at }, 'walk')
  const place = near && (directory.get(near.place.key) ?? facilityPlace(network, near.place.number ?? near.place.key))
  return place && { place, metres: near.metres }
}

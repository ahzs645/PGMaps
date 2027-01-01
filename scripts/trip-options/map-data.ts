/** What `add-map-data.mjs` needs of the page's library. */
import { strToU8 } from 'fflate'
import { haversineKm } from '../../src/lib/geo'
import { squareAt, SQUARES, type SquareAt, type SquareKind } from '../../src/lib/osm/squares'
import { savedSquaresText, SAVED_SQUARES_FILE, type SavedSquares } from '../../src/lib/osm/saved'
import { exploreList } from '../../src/lib/tripOptions/explore'
import { tripPlaces } from '../../src/lib/tripOptions/places'
import { addToPackage } from '../../src/lib/tripOptions/files'
import type { TripOptions } from '../../src/lib/tripOptions'

export { questionFor, readSquare } from '../../src/lib/osm/ask'
export { serverOf, squareKey } from '../../src/lib/osm/squares'
export { openTripPackage } from '../../src/lib/tripOptions/files'

/** Every square that has a place of the trip in it or within `room` km of it. Stations on the way are not places. */
export function squaresOfTrip(trip: TripOptions, room: number): SquareAt[] {
  const points = [
    ...exploreList(trip).map(({ at }) => at),
    ...Object.values(tripPlaces(trip)).flatMap(({ at, kind }) => (kind === 'stay' ? [at] : [])),
  ]
  const squares = new Map<string, SquareAt>()
  for (const kind of ['place', 'rail', 'bus'] satisfies SquareKind[]) {
    const { size } = SQUARES[kind]
    for (const [lng, lat] of points) {
      const { x, y } = squareAt(kind, [lng, lat])
      for (let i = x - 1; i <= x + 1; i++)
        for (let j = y - 1; j <= y + 1; j++) {
          const nearest = [lng, lat].map((n, k) => Math.min(Math.max(n, [i, j][k] * size), ([i, j][k] + 1) * size))
          if (haversineKm(lat, lng, nearest[1], nearest[0]) <= room)
            squares.set(`${kind}/${i}/${j}`, { kind, x: i, y: j })
        }
    }
  }
  return [...squares.values()]
}

export const withFile = (bytes: Uint8Array, root: string, saved: SavedSquares) =>
  addToPackage(bytes, root, { [SAVED_SQUARES_FILE]: strToU8(savedSquaresText(saved)) })

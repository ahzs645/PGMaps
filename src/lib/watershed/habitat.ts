import booleanPointInPolygon from '@turf/boolean-point-in-polygon'

/** Keep source IDs and assessment codes intact, including unknown or unassessed sites.
 * The boundary and points must share a CRS. Sites on the boundary count once.
 */
export function sitesInCatchment<T extends { geometry: GeoJSON.Point | GeoJSON.MultiPoint }>(
  boundary: GeoJSON.Polygon | GeoJSON.MultiPolygon,
  sites: readonly T[],
): T[] {
  return sites.filter(({ geometry }) => {
    const points = geometry.type === 'Point' ? [geometry.coordinates] : geometry.coordinates
    return points.some((point) => booleanPointInPolygon({ type: 'Point', coordinates: point }, boundary))
  })
}

/** Flags for one species on a single, non-overlapping stream piece. Supplied by a network model. */
export interface HabitatPiece {
  streamId: string
  lengthM: number
  accessible: boolean | null
  spawning: boolean | null
  rearing: boolean | null
  lakeRearing: boolean | null
}

/** Classification precedence in the Upper Bulkley fresh reference. null means unclassified. */
export function habitatClass(piece: HabitatPiece) {
  if (piece.accessible !== true) return null
  if (piece.spawning === true) return 'Spawning'
  if (piece.rearing === true) return 'Rearing'
  if (piece.lakeRearing === true) return 'Lake rearing'
  return null
}

/** Count each classified reach ID once even when the model split it at several barriers.
 * Supply lengths measured in a metre CRS and one set of pieces for one species and vintage.
 */
export function summarizeHabitat(pieces: readonly HabitatPiece[]) {
  const streams = new Set<string>()
  const classified = new Set<string>()
  const lengthM = { Spawning: 0, Rearing: 0, 'Lake rearing': 0 }
  let unclassifiedM = 0
  for (const piece of pieces) {
    if (!piece.streamId.trim() || !(Number.isFinite(piece.lengthM) && piece.lengthM >= 0))
      throw Error('Each piece needs a stream ID and a finite non-negative length in metres.')
    streams.add(piece.streamId)
    const label = habitatClass(piece)
    if (label) {
      classified.add(piece.streamId)
      lengthM[label] += piece.lengthM
    } else unclassifiedM += piece.lengthM
  }
  return { streams: streams.size, habitatStreams: classified.size, lengthM, unclassifiedM }
}

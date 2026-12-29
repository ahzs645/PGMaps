/** Which areas hold a place, for a map that counts its points by area. Kept free of DOM and network access. */
import booleanPointInPolygon from '@turf/boolean-point-in-polygon'

type Shape = GeoJSON.Polygon | GeoJSON.MultiPolygon

/**
 * Answers with the indexes of the areas at a place, an edge included. Each part of an area is tested only where its own
 * box holds the place, and an answer is kept, so counting again after a filter or a new date tests nothing: Water's
 * 1,300 facilities against every point of every health area held the page for 3 s each time.
 */
export function areaLookup(features: readonly GeoJSON.Feature<Shape>[]) {
  const parts = features.flatMap(({ geometry }, area) =>
    (geometry.type === 'Polygon' ? [geometry.coordinates] : geometry.coordinates).map((coordinates) => {
      let [west, south, east, north] = [Infinity, Infinity, -Infinity, -Infinity]
      for (const [x, y] of coordinates[0] ?? []) {
        if (x < west) west = x
        if (x > east) east = x
        if (y < south) south = y
        if (y > north) north = y
      }
      return { area, west, south, east, north, shape: { type: 'Polygon' as const, coordinates } }
    }),
  )
  const known = new Map<string, readonly number[]>()
  return (longitude: number, latitude: number): readonly number[] => {
    const key = longitude + ',' + latitude
    let areas = known.get(key)
    if (!areas) {
      const found = new Set<number>()
      for (const part of parts) {
        if (longitude < part.west || longitude > part.east || latitude < part.south || latitude > part.north) continue
        if (
          !found.has(part.area) &&
          booleanPointInPolygon({ type: 'Point', coordinates: [longitude, latitude] }, part.shape)
        )
          found.add(part.area)
      }
      known.set(key, (areas = [...found]))
    }
    return areas
  }
}

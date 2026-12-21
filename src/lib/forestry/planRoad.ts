/** A road a plan keeps: its centreline, and the road project it was designed in. */
export type PlanRoad = { name: string; project: string; geometry: GeoJSON.LineString }

/** Only a geographic 2D centreline can serve as a viewing corridor in Visual quality. */
export function validRoadLine(geometry: unknown): geometry is GeoJSON.LineString {
  if (
    !geometry ||
    typeof geometry !== 'object' ||
    !('type' in geometry) ||
    geometry.type !== 'LineString' ||
    !('coordinates' in geometry)
  )
    return false
  const points = geometry.coordinates
  // The road engine flattens a design to at most 30,000 segments. Bound backup input
  // before a map tries to fit an unbounded set of coordinates.
  if (!Array.isArray(points) || points.length < 2 || points.length > 30_001) return false
  let distinct = false
  for (const point of points) {
    if (!Array.isArray(point) || point.length !== 2) return false
    const [lng, lat] = point
    if (!Number.isFinite(lng) || Math.abs(lng) > 180 || !Number.isFinite(lat) || Math.abs(lat) >= 85) return false
    if (lng !== points[0][0] || lat !== points[0][1]) distinct = true
  }
  return distinct
}

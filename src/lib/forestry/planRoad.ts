/** A road a plan keeps: its centreline, and the road project it was designed in. */
export type PlanRoad = {
  name: string
  project: string
  geometry: GeoJSON.LineString
  /** Ground the road takes, in metres across: from the top of the cut to the toe of the fill. */
  width?: number
  /** Where the width came from. Absent when no width is known. */
  widthFrom?: RoadWidthSource
  /** Mean cleared width of the designed road, in metres. Wider than the road itself. */
  clearing?: number
}
export type RoadWidthSource = 'design' | 'entered'

export const MAX_ROAD_WIDTH_M = 200
export const validRoadWidth = (value: unknown): value is number =>
  typeof value === 'number' && Number.isFinite(value) && value >= 0.5 && value <= MAX_ROAD_WIDTH_M

/** The width fields of a road read from outside, dropping any that do not read. */
export function readRoadWidth(road: Record<string, unknown>): Pick<PlanRoad, 'width' | 'widthFrom' | 'clearing'> {
  if (!validRoadWidth(road.width)) return {}
  return {
    width: road.width,
    widthFrom: road.widthFrom === 'design' ? 'design' : 'entered',
    ...(validRoadWidth(road.clearing) ? { clearing: road.clearing } : {}),
  }
}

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

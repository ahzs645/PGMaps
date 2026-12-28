import { distanceMetres, geometryBounds } from '@/lib/library/geometry'
import {
  MAX_VERTICES,
  itemLabel,
  type LibraryContent,
  type LibraryItem,
  type LibraryItemInput,
  type LibraryRecords,
} from '@/lib/library/model'
import { itemLine } from '@/lib/library/stats'
import { outAndBack } from '@/lib/routeTools/edit'
import { sampleAlong, segmentMetres } from '@/lib/routeTools/geometry'
import { trailShape, type TrailShape } from '@/lib/routeTools/trailShape'

export const SHAPES: TrailShape[] = ['Loop', 'Out and back', 'Point to point']
export const VIEWPOINT = 'Viewpoint'

/** A saved choice takes priority over an estimate from a GPS recording. */
export function chosenShape(tags: readonly string[]) {
  return SHAPES.find((label) => tags.includes(label.toLowerCase()))
}

export function trailSummary(item: Pick<LibraryContent, 'geometry' | 'kind' | 'tags'>) {
  const line = itemLine(item)
  if (!line) return null
  const shape = chosenShape(item.tags) ?? trailShape(line.points, line.distances)
  const km = line.distances[line.distances.length - 1] / 1000
  return { shape, text: [shape, km.toFixed(km < 10 ? 2 : 1) + ' km'].filter(Boolean).join(' · ') }
}

export function isViewpoint(item: LibraryContent) {
  return item.kind === 'waypoint' && item.tags.includes(VIEWPOINT.toLowerCase())
}

/** Make a separate planned route by retracing the same path. Never bridge the
 * two endpoints or invent a GPS recording of a return trip. */
export function returnRoute(item: LibraryContent): LibraryItemInput | undefined {
  const line = itemLine(item)
  if (
    !line ||
    line.points.length * 2 - 1 > MAX_VERTICES ||
    trailShape(line.points, line.distances) !== 'Point to point'
  )
    return
  return {
    kind: 'route',
    title: 'Out and back · ' + itemLabel(item),
    geometry: { type: 'LineString', coordinates: outAndBack(line.points) },
    tags: ['Out and back', ...item.tags.filter((t) => !chosenShape([t]))],
    notes: item.notes,
    colour: item.colour,
    source: item.source,
  }
}

/** Use places from this trail's lists and nearby saved viewpoints. Do not put
 * unrelated personal waypoints on the map just because a trail passes them. */
export function trailPlaces(item: LibraryItem, records: LibraryRecords) {
  const bounds = geometryBounds(item.geometry)
  if (!bounds || item.geometry?.type !== 'LineString') return []
  const [x, y] = item.geometry.coordinates[0]
  const ids = new Set(records.lists.filter((list) => list.itemIds.includes(item.id)).flatMap((list) => list.itemIds))
  return records.items.filter((p) => {
    if (p.kind !== 'waypoint' || p.geometry?.type !== 'Point' || (!ids.has(p.id) && !isViewpoint(p))) return false
    const [lng, lat] = p.geometry.coordinates
    // Neighbouring trails can share a car park. Match a marked start to
    // the first fix, not any point where the two paths come close.
    if (p.tags.includes('start') || / · Start$/i.test(p.title)) return segmentMetres([lng, lat], [x, y]) <= 10
    if (lat < bounds[1] - 0.002 || lat > bounds[3] + 0.002 || lng < bounds[0] - 0.03 || lng > bounds[2] + 0.03)
      return false
    return distanceMetres([lng, lat], item.geometry) <= 100
  })
}

/** The smallest street box spans 500 m. At 300 m intervals consecutive boxes
 * overlap even on long, straight GPX legs. Decline oversized routes. */
export function trailCoverage(trail: LibraryContent) {
  const line = itemLine(trail)
  if (!line || line.distances[line.distances.length - 1] > 120000) return []
  return sampleAlong(line.points, 300).points
}

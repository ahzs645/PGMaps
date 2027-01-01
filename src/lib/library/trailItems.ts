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
import { queryItems } from '@/lib/library/query'
import { outAndBack } from '@/lib/routeTools/edit'
import { sampleAlong, segmentMetres, type LngLat } from '@/lib/routeTools/geometry'
import { TRAIL_SHAPES, trailShape } from '@/lib/routeTools/trailShape'

export { TRAIL_SHAPES }
export const VIEWPOINT = 'Viewpoint'
export const ALL_TRAILS = 'All trails'
export const TRAIL_FILTERS = [ALL_TRAILS, ...TRAIL_SHAPES, 'Viewpoints'] as const
export const TRAIL_ROW_LIMIT = 150
export const TRAIL_PLACE_METRES = 100

/** A saved choice takes priority over an estimate from a GPS recording. */
export function chosenShape(tags: readonly string[]) {
  return TRAIL_SHAPES.find((label) => tags.includes(label.toLowerCase()))
}

/** Replace just the shape label, preserving unrelated tags and the saved geometry. */
export function trailShapeTags(tags: readonly string[], value: string) {
  const rest = tags.filter((tag) => !chosenShape([tag]))
  return TRAIL_SHAPES.some((shape) => shape === value) ? [value, ...rest] : rest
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

export function toggleViewpointTags(item: LibraryContent) {
  return isViewpoint(item) ? item.tags.filter((t) => t !== VIEWPOINT.toLowerCase()) : [VIEWPOINT, ...item.tags]
}

export function viewpointAt(coordinates: LngLat, title: string): LibraryItemInput {
  return { kind: 'waypoint', title, tags: [VIEWPOINT], geometry: { type: 'Point', coordinates } }
}

/** A points-only import opens its list so the new places are immediately visible. */
export function hasTrails(items: readonly Pick<LibraryItemInput, 'kind'>[]) {
  return items.some((item) => item.kind === 'route' || item.kind === 'track')
}

/** The Trails tab on both clients shows lines by default. The Viewpoints
 * filter includes only explicitly marked points, never ordinary waypoints. */
export function trailRows(items: readonly LibraryItem[], text: string, filter: string) {
  const points = filter === 'Viewpoints'
  const matches = queryItems(items, { text, sort: 'name', kinds: points ? ['waypoint'] : ['route', 'track'] })
  return matches.flatMap((item) => {
    if (points) return isViewpoint(item) ? [{ item, detail: VIEWPOINT }] : []
    const summary = trailSummary(item)
    return summary && (filter === ALL_TRAILS || summary.shape === filter) ? [{ item, detail: summary.text }] : []
  })
}

export function restrictedReturn(item: Pick<LibraryContent, 'tags' | 'notes' | 'trail' | 'title'>) {
  return (
    item.trail?.oneWay ||
    /One way\. Check the return via ([^\n]+)/i.exec(item.notes)?.[1]?.replace(/\.$/, '') ||
    (item.tags.includes('one-way') || /^Grouse Grind$/i.test(item.title)
      ? 'Check the approved return with the operator'
      : undefined)
  )
}

/** Make a separate planned route by retracing the same path. Never bridge the
 * two endpoints or invent a GPS recording of a return trip. */
export function returnRoute(item: LibraryContent): LibraryItemInput | undefined {
  if (restrictedReturn(item)) return
  const line = itemLine(item)
  if (
    !line ||
    line.points.length * 2 - 1 > MAX_VERTICES ||
    trailShape(line.points, line.distances) !== 'Point to point'
  )
    return
  const terrain = item.trail?.terrain
  const roundTrip = terrain
    ? {
        ...terrain,
        metres: 2 * terrain.metres,
        gain: terrain.gain + terrain.loss,
        loss: terrain.gain + terrain.loss,
        profile: [...terrain.profile, ...terrain.profile.slice(0, -1).reverse()],
      }
    : undefined
  return {
    kind: 'route',
    ...(roundTrip ? { trail: { terrain: roundTrip, area: item.trail?.area, ref: item.trail?.ref } } : {}),
    title: 'Out and back · ' + itemLabel(item),
    geometry: { type: 'LineString', coordinates: outAndBack(line.points) },
    tags: trailShapeTags(item.tags, 'Out and back'),
    notes: item.trail?.terrain ? 'Retraces the original line. Verify return access before leaving.' : item.notes,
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
  const stops = item.trail?.stops
  if (stops) {
    const waypoints = new Map(
      records.items
        .filter((p) => ids.has(p.id) && p.geometry?.type === 'Point')
        .map((p) => [JSON.stringify([p.title, p.geometry?.coordinates]), p]),
    )
    const linked = stops.flatMap(([type, name, km, point]) => {
      const p = waypoints.get(JSON.stringify([name, point]))
      return p
        ? [
            {
              ...p,
              notes: [type, km == null ? '' : km + ' km from the start of ' + item.title].filter(Boolean).join(' · '),
            },
          ]
        : []
    })
    const seen = new Set(linked.map((p) => p.id))
    return [
      ...linked,
      ...records.items.filter(
        (p) =>
          !seen.has(p.id) &&
          isViewpoint(p) &&
          !p.tags.includes('hiker atlas') &&
          !p.source?.attribution?.includes('Hiker Atlas') &&
          p.geometry?.type === 'Point' &&
          distanceMetres([p.geometry.coordinates[0], p.geometry.coordinates[1]], item.geometry) <= TRAIL_PLACE_METRES,
      ),
    ]
  }
  return records.items.filter((p) => {
    if (p.kind !== 'waypoint' || p.geometry?.type !== 'Point' || (!ids.has(p.id) && !isViewpoint(p))) return false
    const [lng, lat] = p.geometry.coordinates
    // Neighbouring trails can share a car park. Match a marked start to
    // the first fix, not any point where the two paths come close.
    if (p.tags.includes('start') || / · Start$/i.test(p.title)) return segmentMetres([lng, lat], [x, y]) <= 10
    if (lat < bounds[1] - 0.002 || lat > bounds[3] + 0.002 || lng < bounds[0] - 0.03 || lng > bounds[2] + 0.03)
      return false
    return distanceMetres([lng, lat], item.geometry) <= TRAIL_PLACE_METRES
  })
}

/** The smallest street box spans 500 m. At 300 m intervals consecutive boxes
 * overlap even on long, straight GPX legs. Decline oversized routes. */
export function trailCoverage(trail: LibraryContent) {
  const line = itemLine(trail)
  if (!line || line.distances[line.distances.length - 1] > 120000) return []
  return sampleAlong(line.points, 300).points
}

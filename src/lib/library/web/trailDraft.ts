import { appendVertex, outAndBack } from '@/lib/routeTools/edit'
import { lineMetres, type LngLat } from '@/lib/routeTools/geometry'
import { MAX_VERTICES, normaliseContent, type LibraryContent } from '../model'
import { VIEWPOINT } from '../trailItems'

export type DraftKind = 'Path' | 'Loop' | 'Out and back' | 'Viewpoint'

/** The closing edge only exists for an explicitly drawn loop. A GPX import
 * never passes through this function. Preview and save use the same line. */
export function draftTrail(kind: DraftKind, points: LngLat[], name: string): LibraryContent | null {
  if (kind === VIEWPOINT)
    return points.length === 1
      ? normaliseContent({
          kind: 'waypoint',
          title: name,
          tags: [VIEWPOINT],
          geometry: { type: 'Point', coordinates: points[0] },
        })
      : null
  const coordinates =
    kind === 'Loop' && points.length
      ? appendVertex(points, points[0])
      : kind === 'Out and back'
        ? outAndBack(points)
        : points
  if (coordinates.length > MAX_VERTICES) return null
  const item = normaliseContent({
    kind: 'route',
    title: name,
    tags: kind === 'Path' ? [] : [kind],
    geometry: { type: 'LineString', coordinates },
  })
  if (!item || item.geometry?.type !== 'LineString') return null
  if (kind === 'Loop' && new Set(item.geometry.coordinates.map(String)).size < 3) return null
  return item
}

export function draftLength(item: LibraryContent | null) {
  return item?.geometry?.type === 'LineString' ? lineMetres(item.geometry.coordinates.map(([x, y]) => [x, y])) : null
}

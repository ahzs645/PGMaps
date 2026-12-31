import { appendVertex, outAndBack, moveVertex } from '@/lib/routeTools/edit'
import { lineMetres, type LngLat } from '@/lib/routeTools/geometry'
import { MAX_TITLE_LENGTH, MAX_VERTICES, normaliseContent, type LibraryContent } from './model'
import { restrictedReturn, VIEWPOINT, viewpointAt, trailShapeTags } from './trailItems'

export const DRAFT_KINDS = ['Path', 'Loop', 'Out and back', 'Viewpoint'] as const
export type DraftKind = (typeof DRAFT_KINDS)[number]

export function draftSeed(item?: LibraryContent) {
  const geometry = item?.geometry
  const point = geometry?.type === 'Point'
  const points: LngLat[] = point
    ? [[geometry.coordinates[0], geometry.coordinates[1]]]
    : geometry?.type === 'LineString'
      ? geometry.coordinates.map(([x, y]) => [x, y])
      : []
  return {
    kind: (point ? VIEWPOINT : 'Path') as DraftKind,
    points,
    name: item ? item.title.slice(0, MAX_TITLE_LENGTH - ' (copy)'.length) + ' (copy)' : '',
    // A modified line no longer has the original hike's ascent, access or directions.
    notes: item?.source?.name === 'Hiker Atlas' ? '' : (item?.notes ?? ''),
  }
}

export function parseTrailPoint(text: string): LngLat | null {
  const numbers = text.trim().split(/\s*,\s*|\s+/)
  if (numbers.length !== 2 || !numbers.every((v) => /^[+-]?(?:\d+(?:\.\d*)?|\.\d+)$/.test(v))) return null
  const [lat, lng] = numbers.map(Number)
  return Math.abs(lat) <= 90 && Math.abs(lng) <= 180 ? [lng, lat] : null
}
export const pointLabel = ([lng, lat]: LngLat) => lat.toFixed(5) + ', ' + lng.toFixed(5)
export const draftLimit = (kind: DraftKind) =>
  kind === VIEWPOINT
    ? 1
    : kind === 'Out and back'
      ? Math.floor((MAX_VERTICES + 1) / 2)
      : kind === 'Loop'
        ? MAX_VERTICES - 1
        : MAX_VERTICES
/** Human-facing point numbers start at one. A blank number appends. */
export function setDraftPoint(kind: DraftKind, points: LngLat[], point: LngLat, number: string) {
  if (kind === VIEWPOINT) return [point]
  if (!number.trim()) return points.length < draftLimit(kind) ? appendVertex(points, point) : points
  return /^\d+$/.test(number) ? moveVertex(points, Number(number) - 1, point) : points
}

/** The closing edge only exists for an explicitly drawn loop. A GPX import
 * never passes through this function. Preview and save use the same line. */
export function draftTrail(
  kind: DraftKind,
  points: LngLat[],
  name: string,
  notes = '',
  original?: LibraryContent,
): LibraryContent | null {
  if (original && restrictedReturn(original)) return null
  const source = original?.source
  if (kind === VIEWPOINT)
    return points.length === 1
      ? normaliseContent({
          ...viewpointAt(points[0], name),
          notes,
          source,
          tags: [VIEWPOINT, ...(original?.tags ?? [])],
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
    notes,
    source,
    tags: trailShapeTags(original?.tags ?? [], kind),
    geometry: { type: 'LineString', coordinates },
  })
  if (!item || item.geometry?.type !== 'LineString') return null
  if (kind === 'Loop' && new Set(item.geometry.coordinates.map(String)).size < 3) return null
  return item
}

export function draftLength(item: LibraryContent | null) {
  return item?.geometry?.type === 'LineString' ? lineMetres(item.geometry.coordinates.map(([x, y]) => [x, y])) : null
}

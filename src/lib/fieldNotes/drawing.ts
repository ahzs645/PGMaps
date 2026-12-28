import {
  appendSketchPoint,
  formatSketchArea,
  formatSketchDistance,
  sketchStats,
  type LngLat,
  type SketchMode,
} from '@/lib/geo/mapSketch'
import { snapVertex } from './geometry'
import { maxPoints, validLocation, type FieldNote } from './notebook'

type Drawing = Pick<FieldNote, 'kind' | 'points'>
export type DrawingMode = Exclude<SketchMode, 'idle'>

/** Both clients store open rings. Only the view knows which saved items are available for snapping. */
export function placeVertex(
  { kind, points }: Drawing,
  point: LngLat,
  vertex?: number,
  targets?: Iterable<{ points: LngLat[] }>,
) {
  if (kind === 'track' || !validLocation(point)) return
  if (vertex === undefined ? points.length >= maxPoints : !points[vertex]) return
  const location = targets ? snapVertex(point, targets) : point
  const next =
    kind === 'point'
      ? [location]
      : vertex === undefined
        ? appendSketchPoint(points, location)
        : points.map((p, i) => (i === vertex ? location : p))
  if (next === points) return
  return { points: next, snapped: location !== point }
}

export function cycleVertex(points: LngLat[], vertex?: number, step: 1 | -1 = 1) {
  if (!points.length) return
  const start = vertex ?? (step === 1 ? -1 : 0)
  return (start + step + points.length) % points.length
}

export function drawingStats({ kind, points }: Drawing, mode: DrawingMode) {
  return sketchStats(kind === 'polygon' ? 'polygon' : 'line', points, mode === 'complete')
}

export function describeMeasurement(item: Drawing, mode: DrawingMode) {
  const stats = drawingStats(item, mode)
  if (!stats) return
  const distance = formatSketchDistance(stats.length)
  if (item.kind !== 'polygon') return distance
  const label = mode === 'complete' && item.points.length >= 3 ? 'Perimeter' : 'Path'
  const length = label + ' ' + distance
  return stats.area ? formatSketchArea(stats.area) + ' · ' + length : length
}

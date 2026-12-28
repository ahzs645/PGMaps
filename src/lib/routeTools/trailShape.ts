import { nearestSegment } from './edit'
import { cumulativeMetres, pointAtMetres, segmentMetres, type LngLat } from './geometry'

export const TRAIL_SHAPES = ['Loop', 'Out and back', 'Point to point'] as const
export type TrailShape = (typeof TRAIL_SHAPES)[number]

/** A display hint only. Never close a gap or add a return leg. Compare samples
 * with the return path, since a small detour can shift all the paired distances.
 * Bound the work per row even for recordings with thousands of fixes. */
export function trailShape(line: readonly LngLat[], distances = cumulativeMetres(line)): TrailShape | null {
  const length = distances[distances.length - 1]
  if (line.length < 2 || !(length > 0)) return null
  if (segmentMetres(line[0], line[line.length - 1]) > Math.min(120, length * 0.06)) return 'Point to point'
  const tolerance = Math.min(35, length * 0.035)
  const steps = Math.min(120, Math.max(20, Math.ceil(length / 60)))
  const back = Array.from({ length: steps + 1 }, (_, i) =>
    pointAtMetres(line, distances, length * (1 - i / (2 * steps))),
  )
  let matched = 0
  for (let i = 1; i <= 20; i++) {
    const out = pointAtMetres(line, distances, (length * i) / 42)
    const nearest = nearestSegment(back, out)
    if (nearest && nearest.metres <= tolerance) matched++
    if (i - matched > 4) return 'Loop'
  }
  return 'Out and back'
}

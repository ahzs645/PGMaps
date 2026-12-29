import { offsetCoordinate } from './engine'
import type { RoadAnalysis } from './types'
import type { GridBounds, ToGrid } from '../../lib/watershed/surfaceGrid'
export * from '../../lib/watershed/surfaceGrid'

/**
 * Projected bbox of the centreline and both daylight (catch) points of every station, plus
 * `bufferM`. An unresolved daylight falls back to the outermost sampled section offset.
 */
export function corridorBounds(analysis: RoadAnalysis, toGrid: ToGrid, bufferM: number): GridBounds {
  let minX = Infinity,
    minY = Infinity,
    maxX = -Infinity,
    maxY = -Infinity
  const add = ([x, y]: [number, number]) => {
    if (!Number.isFinite(x) || !Number.isFinite(y)) return
    minX = Math.min(minX, x)
    minY = Math.min(minY, y)
    maxX = Math.max(maxX, x)
    maxY = Math.max(maxY, y)
  }
  for (const c of analysis.centerline) add(toGrid(c))
  for (const s of analysis.stations) {
    const [x0, y0] = toGrid(s.coordinate)
    add([x0, y0])
    const reach = Math.max(1, ...s.section.map((p) => Math.abs(p.offset)))
    const right = toGrid(offsetCoordinate(s.coordinate, s.bearing + 90, reach))
    const ux = (right[0] - x0) / reach,
      uy = (right[1] - y0) / reach
    const left = Math.abs(s.leftDaylightM ?? reach),
      rightD = Math.abs(s.rightDaylightM ?? reach)
    add([x0 - ux * left, y0 - uy * left])
    add([x0 + ux * rightD, y0 + uy * rightD])
  }
  if (!Number.isFinite(minX)) throw Error('The road has no stations to bound.')
  return [minX - bufferM, minY - bufferM, maxX + bufferM, maxY + bufferM]
}

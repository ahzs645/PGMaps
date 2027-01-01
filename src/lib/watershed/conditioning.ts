/** HU PDF pp. 8–9, 30–33. Coordinates and elevations in projected metres. */
import { cloneSurfaceGrid, type SurfaceGrid } from './surfaceGrid'

type XY = [number, number]
export interface CrossingEdit {
  id: string
  source: 'inventory' | 'interpreted'
  line: XY[]
  /** Lowest point below the road, supplied by the reviewer. Never inferred from road fill. */
  downstreamM: number
}

/** Rasterize the union of round-ended, 2 m line buffers by cell centre. Cut only, never add fill. */
export function cutCrossings(grid: SurfaceGrid, edits: CrossingEdit[]) {
  if (grid.tiles) throw new Error('Crossing edits require a dense grid')
  if (
    !Number.isInteger(grid.width) ||
    !Number.isInteger(grid.height) ||
    grid.width < 1 ||
    grid.height < 1 ||
    !grid.origin.every(Number.isFinite)
  )
    throw new Error('Invalid grid dimensions')
  if (!(Number.isFinite(grid.cellM) && grid.cellM > 0) || grid.values.length !== grid.width * grid.height) {
    throw new Error('Invalid grid dimensions')
  }
  const out = cloneSurfaceGrid(grid)
  const [x0, y0] = grid.origin
  const { cellM, width, height } = grid
  for (const { id, line, downstreamM } of edits) {
    if (
      line.length < 2 ||
      !line.every((p) => p.length === 2 && p.every(Number.isFinite)) ||
      !Number.isFinite(downstreamM)
    )
      throw new Error(`Invalid crossing ${id}`)
    for (let j = 1; j < line.length; j++) {
      const [x, y] = line[j - 1]
      const [u, v] = line[j]
      const dx = u - x,
        dy = v - y,
        len2 = dx * dx + dy * dy
      if (!len2) throw new Error(`Zero length segment in ${id}`)
      const left = Math.max(0, Math.ceil((Math.min(x, u) - 2 - x0) / cellM))
      const right = Math.min(width - 1, Math.floor((Math.max(x, u) + 2 - x0) / cellM))
      const top = Math.max(0, Math.ceil((y0 - Math.max(y, v) - 2) / cellM))
      const bottom = Math.min(height - 1, Math.floor((y0 - Math.min(y, v) + 2) / cellM))
      for (let r = top; r <= bottom; r++) {
        for (let c = left; c <= right; c++) {
          const a = x0 + c * cellM - x,
            b = y0 - r * cellM - y
          const t = Math.min(1, Math.max(0, (a * dx + b * dy) / len2))
          if ((a - dx * t) ** 2 + (b - dy * t) ** 2 > 4) continue
          const i = r * width + c
          out.values[i] = Math.min(out.values[i], downstreamM)
        }
      }
    }
  }
  return out
}

/** Apply an unweighted upstream-only threshold to inclusive PGMaps area. */
export function streamMask(areaM2: Float64Array, cellM: number, cutoffCells: number) {
  if (!Number.isSafeInteger(cutoffCells) || cutoffCells < 1 || !(cellM > 0 && Number.isFinite(cellM)))
    throw new Error('Expected whole upstream cells and positive resolution')
  // PGMaps includes this cell. ArcGIS unweighted accumulation starts at zero.
  return Uint8Array.from(areaM2, (area) => Number(Math.round(area / (cellM * cellM)) - 1 >= cutoffCells))
}

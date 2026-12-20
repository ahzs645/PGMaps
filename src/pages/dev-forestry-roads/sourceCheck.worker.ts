/// <reference lib="webworker" />
import { gridContacts } from '../../lib/watershed/terrainScreen'
import type { Coordinate, SurfaceGrid } from '../../lib/watershed/surfaceGrid'

export interface CheckGrid {
  grid: SurfaceGrid
  line: Coordinate[]
  thresholdHa: number
}
export type GridResult = { result: ReturnType<typeof gridContacts> } | { error: string }
self.onmessage = ({ data }: MessageEvent<CheckGrid>) => {
  try {
    self.postMessage({ result: gridContacts(data.grid, data.line, data.thresholdHa) } satisfies GridResult)
  } catch (error) {
    self.postMessage({ error: error instanceof Error ? error.message : 'Terrain check failed.' } satisfies GridResult)
  }
}

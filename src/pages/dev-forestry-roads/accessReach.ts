import { runCooperatively } from './cooperative'
import {
  DEFAULT_SKID_CELL_M,
  DEFAULT_SKID_RULE,
  lineCells,
  prepareSkidGrid,
  skidReachOnGrid,
  type SkidReachInput,
  type SkidReachSummary,
} from './skidReach'
import type { ContextFeature, Coordinate } from './types'

interface AccessReachInput extends Pick<SkidReachInput, 'block' | 'ground' | 'toGrid' | 'toLonLat'> {
  context: ContextFeature[]
  resolutionM: number
  routes: { coordinates: Coordinate[] }[]
}

/**
 * Comparable ground-skid screen. Read the block once and seed each run with only the
 * part of that alternative inside the block. Counting unverified host roads, or feeding
 * every candidate into a single run, would overstate the area each road serves.
 */
export async function accessReach(
  { routes, block, ground, toGrid, toLonLat, context, resolutionM }: AccessReachInput,
  signal?: AbortSignal,
): Promise<SkidReachSummary[]> {
  if (!routes.length) return []
  const sg = await runCooperatively(
    prepareSkidGrid({
      block,
      ground,
      toGrid,
      toLonLat,
      roads: [],
      offBlockM: 0,
      rule: DEFAULT_SKID_RULE,
      cellM: Math.max(DEFAULT_SKID_CELL_M, resolutionM),
    }),
    { signal },
  )
  const project = (line: number[][]) => line.map(([lon, lat]) => toGrid([lon, lat]))
  // No extraction treatment is inferred from avoidance polygons. The full
  // Extraction reach panel lets the operator assign a treatment to each area.
  for (const feature of context) {
    if (feature.kind !== 'stream' || feature.geometry.type !== 'LineString') continue
    for (const cell of lineCells(sg.grid, project(feature.geometry.coordinates))) sg.barrier[cell] = 1
  }
  const summaries: SkidReachSummary[] = []
  for (const route of routes) {
    sg.sourceRoad.fill(-1)
    for (const cell of lineCells(sg.grid, project(route.coordinates))) {
      if (sg.block[cell] && !sg.barrier[cell]) sg.sourceRoad[cell] = 0
    }
    const result = await runCooperatively(skidReachOnGrid(sg), { signal })
    summaries.push(result.summary)
  }
  return summaries
}

// A landform read from the terrain, and how it was read, apart from `TerrainLandformFinder.tsx` so DOM-free files can name it without
// reaching the component (which re-exports it).
import type { TerrainLandform } from './landformFromTerrain'
import type { RidgeLayer } from './ridgeLayers'
import type { TargetPolygon } from './types'

export type LandformMethod = 'facing' | 'ridge-layer' | 'visible-face'

export type TerrainCandidate = TerrainLandform & {
  blockId: string
  blockName: string
  /** The block's geometry as read, so an edited block no longer matches its candidate. */
  blockGeometry: TargetPolygon['geometry']
  /** How it was read: the face turned to the viewer, or the ridge layer seen from it. Absent is `facing`. */
  method?: LandformMethod
  /** Ridge layer only: the bands seen from the first station that sees the block, nearest first. */
  layers?: RidgeLayer[]
  stationsSeeing?: number
  stationCount?: number
  /** Where it was read from: "the road", an inventory viewpoint's name, or a picked point. */
  vantageName?: string
}

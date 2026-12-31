// Terrain analysis (slope, aspect, elevation band, flat ground, a combined filter, sun and shadow)
// computed in the browser from DEM tiles. The layer and its legend are the toolkit's
// (`MapTerrainAnalysis`, `TerrainAnalysisLegend`); PGMaps reads Mapterhorn's DEM unless told otherwise.
import {
  MapTerrainAnalysis as ToolkitMapTerrainAnalysis,
  type MapTerrainAnalysisProps,
} from '@/components/ui/map-layers'
import { MAPTERHORN_DEM } from '@/lib/geo/mapterhorn'

export {
  TerrainAnalysisLegend,
  DEFAULT_TERRAIN_ANALYSIS_MIN_ZOOM,
  TERRAIN_ANALYSIS_KINDS,
  TERRAIN_SHADE_NOW_STEP_MS,
  type TerrainAnalysisLegendProps,
} from '@/components/ui/map-layers'

export type TerrainAnalysisLayerProps = Omit<MapTerrainAnalysisProps, 'dem'> & {
  /** Default Mapterhorn's Terrarium tiles (`MAPTERHORN_DEM`). */
  dem?: MapTerrainAnalysisProps['dem']
}

/** `MapTerrainAnalysis` on Mapterhorn's DEM: render inside a `<Map>`. */
export function MapTerrainAnalysis({ dem = MAPTERHORN_DEM, ...props }: TerrainAnalysisLayerProps) {
  return <ToolkitMapTerrainAnalysis dem={dem} {...props} />
}

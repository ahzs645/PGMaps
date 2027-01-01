import type { ModelTiles } from '@pgmaps/geo-toolkit/model3d/tileset'
import type { BuildingModel, ModelData } from '../analysisWorkflows'

type RoofRecord = Pick<BuildingModel, 'id' | 'ground_m' | 'rmse_m' | 'success' | 'closed_edge_incidence'>
export interface RoofRequest {
  format: 'glb' | 'tiles'
  selected?: string
  records: RoofRecord[]
  source: string
  candidates: string
  sequence: string
  engine: string
}
export type RoofJob = RoofRequest & { bytes: ArrayBuffer }
export type RoofOutput = {
  count: number
  triangles: number
} & (
  | { kind: 'glb'; bytes: Uint8Array }
  | { kind: 'tiles'; tileset: ModelTiles['tileset']; content: Record<string, Uint8Array>; archive: Uint8Array }
)
export type RoofReply = RoofOutput | { error: string }

// A fixed local origin keeps separately exported patches aligned in Blender.
export const ROOF_ORIGIN = {
  kind: 'grid' as const,
  epsg: 3157,
  easting: 512300,
  northing: 5971700,
  elevation: 750,
  verticalDatum: 'CGVD2013 (CGG2013), EPSG:6647',
}

export const TILE_PLACEMENT =
  'For display on a flat map, each roof patch uses its own modelled ground as zero. Use the original GLB for survey elevations.'

export function roofRequest(models: ModelData, format: RoofRequest['format'], selected?: string): RoofRequest {
  return {
    format,
    selected,
    source: models.source_sha256,
    candidates: models.candidate_sha256,
    sequence: models.cityjson_sha256,
    engine: models.engine.version,
    records: models.records
      .filter((r) => selected === undefined || r.id === selected)
      .map(({ id, ground_m, rmse_m, success, closed_edge_incidence }) => ({
        id,
        ground_m,
        rmse_m,
        success,
        closed_edge_incidence,
      })),
  }
}

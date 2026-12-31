type StandardRaster = 'height' | 'terrain' | 'slope' | 'cover' | 'crowns' | 'support'
export type RasterKey = StandardRaster | 'confidence'
export const GROUND_CLASSES = ['Measured', 'Interpolated', 'Missing'] as const
export interface RasterPreview {
  file: string
  title: string
  min: number
  max: number
  unit: string
  colors: string[]
}
export interface AnalysisSummary {
  source_points: number
  source_sha256: string
  crs?: string
  vertical_datum?: string
  resolution_m?: number
  classification_counts?: Record<string, number>
  width?: number
  height?: number
  bounds_utm?: [number, number, number, number]
  observed_area_ha: number
  supported_area_ha: number
  ground_supported_percent: number
  observed_cells?: number
  ground_observed_cells?: number
  ground_interpolated_cells?: number
  ground_missing_cells?: number
  surface_cells_above_80m_excluded?: number
  tree_candidate_count: number
  building_candidate_count: number
  elevated_area_percent: number
  elevated_first_return_cover_percent: number
  height_stats_m: { median: number; p95: number; max: number }
  elevated_surface_height_stats_m: { median: number; p95: number }
  tree_detection_sensitivity: { minimum_separation_m: number; local_maxima: number }[]
  return_height_profile: { bins_m: string[]; counts: number[] }
  limitations: string[]
  bounds_wgs84: [number, number, number, number]
  rasters: Record<StandardRaster, RasterPreview> & { confidence?: RasterPreview }
  image_coordinates: [number, number][]
  sample_grid: { file: string; width: number; height: number; bounds_mercator: number[] }
  highlights: { label: string; center: [number, number]; zoom: number; note: string }[]
  downloads: { file: string; label: string }[]
  geolibre?: { tools: string[]; tree_candidate_count?: number; tree_scope?: string }
}

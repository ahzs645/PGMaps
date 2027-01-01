import type { StudyAreaRegion } from '@/lib/studyArea/types'
import type { Study } from '../types'

// These are the two City files in Parks' ecology group. The group loader also
// requests three unrelated datasets and treats missing files as empty.
export const CONSTRAINTS = {
  flood: {
    label: 'Flood hazard',
    source: '/data/citypg/ocp_2025_flood_hazard.geojson',
    layer: 51,
    color: '#0284c7',
  },
  wildfire: {
    label: 'Wildfire development',
    source: '/data/citypg/ocp_2025_wildfire_development.geojson',
    layer: 48,
    color: '#dc2626',
  },
}
export type Constraint = keyof typeof CONSTRAINTS
export type Source = GeoJSON.FeatureCollection<GeoJSON.Polygon | GeoJSON.MultiPolygon>
export type City = StudyAreaRegion['feature']['geometry']
export interface ConstraintInput {
  city: City
  study: Study
  source: Source
  layer: Constraint
}

export function readConstraintSource(value: unknown): Source {
  const data = value as Source
  if (
    data?.type !== 'FeatureCollection' ||
    !Array.isArray(data.features) ||
    !data.features.length ||
    data.features.some(
      (f) => f?.type !== 'Feature' || (f.geometry?.type !== 'Polygon' && f.geometry?.type !== 'MultiPolygon'),
    )
  ) {
    throw Error('Planning polygons are missing or unsupported.')
  }
  return data
}

export async function cityBoundary(signal: AbortSignal) {
  const { loadStudyAreaRegions } = await import('@/lib/studyArea/regions')
  const regions = await loadStudyAreaRegions('bcMunicipality', 'municipality', signal)
  const pg = regions.find((r) => r.code === '38' && r.name === 'City of Prince George')
  if (!pg) throw Error('Prince George municipal boundary unavailable.')
  return pg.feature.geometry
}

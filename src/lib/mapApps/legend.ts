import { areaLevels, regions, type AreaLevel } from './boundaries'
import type { MapAppId } from './catalogue'

/** The vector tile feed is a candidate screen. It has no complete row count. */
export const parcels = {
  candidate: { label: 'Initial candidate parcel', color: '#0f766e', symbol: 'area' },
  selected: { label: 'Selected parcel', color: '#f97316', symbol: 'outline' },
  line: '#115e59',
  opacity: 0.48,
} as const

export type LegendSymbol = 'point' | 'area' | 'line' | 'outline'
export function geometrySymbol(type?: GeoJSON.Geometry['type']): LegendSymbol | undefined {
  if (type === 'Polygon' || type === 'MultiPolygon') return 'area'
  if (type === 'LineString' || type === 'MultiLineString') return 'line'
  if (type === 'Point' || type === 'MultiPoint') return 'point'
}

/** Describe the geography actually present in the local feature set. */
export function boundaryLabel(id: MapAppId, level: AreaLevel | undefined = areaLevels(id)?.[0]) {
  if (level) return regions[level].label
  switch (id) {
    case 'density':
    case 'index':
    case 'correlate':
    case 'walkability':
      return 'Community boundaries'
    case 'drought':
      return 'B.C. drought basins'
    case 'explorer':
    case 'parks':
      return 'Park boundaries'
    case 'assessment':
      return 'Assessment parcels'
    case 'parcelmap':
      return 'Parcel boundaries'
    case 'heatShade':
      return 'Intact forest areas'
    default:
      return 'Area boundaries'
  }
}

export const remediationSite = { label: 'Registry site location', color: '#d97706' } as const

import { areaLevels, regions, type AreaLevel } from './boundaries'
import type { MapAppId } from './catalogue'

/** The vector tile feed is a candidate screen. It has no complete row count. */
export const parcels = {
  candidate: { label: 'Initial candidate parcel', color: '#0f766e', symbol: 'area' },
  selected: { label: 'Selected parcel', color: '#f97316', symbol: 'outline' },
  line: '#115e59',
  opacity: 0.48,
} as const

export type LegendSymbol = 'point' | 'area' | 'line' | 'outline' | 'diamond' | 'double-diamond' | 'no-go'
export type LegendEntry = {
  label: string
  color: string
  symbol?: LegendSymbol
  dashed?: boolean
  palette?: readonly { color: string; label: string }[]
  group?: string
  detail?: string
  count?: number
  layer?: string
  noData?: boolean
}
export type LegendSection = {
  title: string
  columns?: 1 | 2
  entries: readonly LegendEntry[]
  /** `given` keeps the entries as listed; otherwise points, lines and areas are each kept together. */
  order?: 'given'
  /** A continuous scale, drawn as one bar. `entries` still name its two ends. */
  gradient?: LegendGradient
  /** What a larger mark means, drawn after the entries. */
  size?: LegendSize
}
export type LegendSize = { minLabel: string; maxLabel: string; sizes: number[] }
export type LegendGradient = { colors: readonly string[]; minLabel: string; maxLabel: string }

/** The same visible entries drive the expanded sections and the collapsed colour strip. */
export function sectionedLegend(title: string, groups: LegendSection[], subtitle = '') {
  const sections = groups.filter((group) => group.entries.length)
  return { title, subtitle, sections, bins: sections.flatMap((group) => group.entries), ends: undefined }
}

/** A flat scale is one untitled group. Adjacent plain layers read as a
 * single list. Never reorder the categories of a scale or move missing data. */
export function legendSections(entries: readonly LegendEntry[], sections?: readonly LegendSection[]): LegendSection[] {
  if (sections) return sections.filter((section) => section.entries.length)
  const groups = new Map<string, LegendEntry[]>()
  for (const entry of entries) {
    const title = entry.group ?? ''
    const group = groups.get(title)
    if (group) group.push(entry)
    else groups.set(title, [entry])
  }
  return Array.from(groups, ([title, items]) => ({ title, entries: items }))
}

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

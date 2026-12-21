import { HEATMAP_COLOR_RAMPS } from '@pgmaps/geo-toolkit/map/map-styles'

export const ICBC_TIMELINE_WINDOW_OPTIONS = [
  { value: 1, label: '1 yr' },
  { value: 2, label: '2 yr' },
  { value: 5, label: '5 yr' },
  { value: -1, label: 'Cumul.' },
]

export interface IcbcManifestDataset {
  id: string
  title: string
  sourceUrl: string
  csv: string
  geojson: string
  rows: number
  geocodedRows: number
  yearStart?: number
  yearEnd?: number
  fields: string[]
}

export interface IcbcManifest {
  source: string
  sourceProfile: string
  sourceLicense: string
  city: string
  yearStart?: number
  yearEnd?: number
  generatedAt: string
  datasets: IcbcManifestDataset[]
}

export interface IcbcCrashProperties {
  dataset: string
  datasetTitle: string
  year: number
  location: string
  municipality: string
  crashCount: number
  sourceLocationName: string
  geocodeMatchType: string
}

export type IcbcCrashFeature = GeoJSON.Feature<GeoJSON.Point, IcbcCrashProperties>
export type IcbcCrashFeatureCollection = GeoJSON.FeatureCollection<GeoJSON.Point, IcbcCrashProperties>

export const ICBC_DATASET_LABELS: Record<string, string> = {
  all_crashes: 'All crashes',
  car_crashes: 'Car crashes',
  pedestrian_crashes: 'Person crashes',
  cyclist_crashes: 'Bike crashes',
  motorcycle_crashes: 'Motorcycle crashes',
}

export const ICBC_DATASET_HELP: Record<string, string> = {
  all_crashes: 'All ICBC reported crash locations.',
  car_crashes:
    'Derived from all crashes by subtracting pedestrian, cyclist, and motorcycle crash counts at matching locations.',
  pedestrian_crashes: 'Crashes involving pedestrians.',
  cyclist_crashes: 'Crashes involving cyclists.',
  motorcycle_crashes: 'Crashes involving motorcycles.',
}

export const ICBC_CRASH_TYPE_LEGEND = [
  { id: 'car_crashes', label: 'Car crashes', color: '#2563eb' },
  { id: 'pedestrian_crashes', label: 'Person crashes', color: '#dc2626' },
  { id: 'cyclist_crashes', label: 'Bike crashes', color: '#16a34a' },
  { id: 'motorcycle_crashes', label: 'Motorcycle crashes', color: '#9333ea' },
]

export function getIcbcDatasetLabel(dataset: IcbcManifestDataset | null | undefined): string {
  if (!dataset) return 'Crash locations'
  return ICBC_DATASET_LABELS[dataset.id] ?? dataset.title
}

export function getIcbcDatasetLabelById(datasetId: string, fallback: string): string {
  return ICBC_DATASET_LABELS[datasetId] ?? fallback
}

export function getIcbcCrashTypeColor(datasetId: string): string {
  return ICBC_CRASH_TYPE_LEGEND.find((item) => item.id === datasetId)?.color ?? '#f97316'
}

export function getIcbcMarkerSize(crashCount: number, maxCrashCount: number): number {
  if (!Number.isFinite(crashCount) || crashCount <= 0) return 8
  if (!Number.isFinite(maxCrashCount) || maxCrashCount <= 0) return 8
  return Math.max(8, Math.min(28, 7 + Math.sqrt(crashCount / maxCrashCount) * 22))
}

export function getIcbcLocationKey(feature: GeoJSON.Feature<GeoJSON.Point, IcbcCrashProperties>): string {
  return `${feature.properties.dataset}:${feature.properties.location}`
}

export function aggregateIcbcCrashFeatures(
  features: Array<GeoJSON.Feature<GeoJSON.Point, IcbcCrashProperties>>,
  timelineEnabled: boolean,
  timelineDate: Date | null,
  timelineWindowSize: number,
  yearStart: number | null,
) {
  let filtered = features
  if (timelineEnabled && timelineDate) {
    const currentYear = timelineDate.getFullYear()
    const isCumulative = timelineWindowSize === -1
    const rangeStart = isCumulative ? (yearStart ?? currentYear) : currentYear
    const rangeEnd = isCumulative ? currentYear : currentYear + timelineWindowSize - 1
    filtered = features.filter((feature) => {
      const year = feature.properties.year
      return year >= rangeStart && year <= rangeEnd
    })
  }

  const byLocation = new Map<string, (typeof features)[number]>()
  for (const feature of filtered) {
    const key = getIcbcLocationKey(feature)
    const existing = byLocation.get(key)
    if (existing) {
      existing.properties = {
        ...existing.properties,
        crashCount: existing.properties.crashCount + feature.properties.crashCount,
      }
    } else {
      byLocation.set(key, {
        ...feature,
        properties: { ...feature.properties },
      })
    }
  }
  return Array.from(byLocation.values())
}

export const icbcDensity = {
  intensityStops: [
    [8, 0.8],
    [11, 1.35],
    [14, 2.1],
  ],
  radiusStops: [
    [8, 18],
    [11, 34],
    [14, 52],
  ],
  opacity: [
    [8, 0.62],
    [14, 0.78],
  ],
  colorRamp: HEATMAP_COLOR_RAMPS.crime,
} as const

// A one-crash selection still needs strictly increasing interpolation stops.
export const icbcWeightStops = (maximum: number) => [1, 0.15, Math.max(2, maximum), 1]

/** Points are opt-in, density is opt-out on both clients. */
export function icbcParams(params: URLSearchParams, dataset: string | null, points: boolean, heat: boolean) {
  if (dataset) params.set('icbcDataset', dataset)
  else params.delete('icbcDataset')
  if (points) params.set('icbcPoints', '1')
  else params.delete('icbcPoints')
  if (!heat) params.set('icbcHeatmap', '0')
  else params.delete('icbcHeatmap')
}

export function icbcYearCounts(rows: readonly IcbcCrashFeature[]) {
  const counts = new Map<string, number>()
  for (const { properties: p } of rows) {
    const key = String(p.year)
    counts.set(key, (counts.get(key) ?? 0) + (Number(p.crashCount) || 0))
  }
  return counts
}

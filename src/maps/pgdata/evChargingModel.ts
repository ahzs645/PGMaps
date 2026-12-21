import booleanPointInPolygon from '@turf/boolean-point-in-polygon'
import { PointGrid } from '../scorebuilder/lib/pointGrid'

export type EvChargingFeature = GeoJSON.Feature<
  GeoJSON.Point,
  {
    id?: number
    name?: string
    city?: string
    province?: string
    network?: string
    access?: string
    connectors?: string
    level2?: number | null
    dcFast?: number | null
  }
>

export type EvChargingFeatureCollection = GeoJSON.FeatureCollection<GeoJSON.Point, EvChargingFeature['properties']>

export interface EvChargingSummaryStats {
  stationCount: number
  stationSharePercent: number
  level2Ports: number
  dcFastPorts: number
  totalPorts: number
  level2StationCount: number
  dcFastStationCount: number
  dcFastPortPercent: number
  densityPer1000Km2: number | null
  areaKm2: number | null
  topNetwork: string
  topNetworkCount: number
}

export interface EvChargingBoundarySummary extends EvChargingSummaryStats {
  boundaryId: string
  boundaryName: string
}

type EvBoundaryFeatureProperties = EvChargingBoundarySummary &
  Record<string, unknown> & {
    code: string
    name: string
    metricValue: number
  }

type EvBoundaryFeatureCollection = GeoJSON.FeatureCollection<
  GeoJSON.Polygon | GeoJSON.MultiPolygon,
  EvBoundaryFeatureProperties
>

function getEvPortCount(value: number | null | undefined): number {
  return Number.isFinite(value) ? Number(value) : 0
}

function summarizeEvChargingFeatures(
  features: EvChargingFeature[],
  totalStationCount: number,
  areaKm2: number | null,
): EvChargingSummaryStats {
  const networkCounts = new Map<string, number>()
  let level2Ports = 0
  let dcFastPorts = 0
  let level2StationCount = 0
  let dcFastStationCount = 0

  for (const feature of features) {
    const level2 = getEvPortCount(feature.properties?.level2)
    const dcFast = getEvPortCount(feature.properties?.dcFast)
    level2Ports += level2
    dcFastPorts += dcFast
    if (level2 > 0) level2StationCount += 1
    if (dcFast > 0) dcFastStationCount += 1

    const network = feature.properties?.network?.trim() || 'Unknown'
    networkCounts.set(network, (networkCounts.get(network) ?? 0) + 1)
  }

  let topNetwork = 'n/a'
  let topNetworkCount = 0
  for (const [network, count] of networkCounts) {
    if (count > topNetworkCount) {
      topNetwork = network
      topNetworkCount = count
    }
  }

  const totalPorts = level2Ports + dcFastPorts
  return {
    stationCount: features.length,
    stationSharePercent: totalStationCount > 0 ? (features.length / totalStationCount) * 100 : 0,
    level2Ports,
    dcFastPorts,
    totalPorts,
    level2StationCount,
    dcFastStationCount,
    dcFastPortPercent: totalPorts > 0 ? (dcFastPorts / totalPorts) * 100 : 0,
    densityPer1000Km2: areaKm2 && areaKm2 > 0 ? (features.length / areaKm2) * 1000 : null,
    areaKm2,
    topNetwork,
    topNetworkCount,
  }
}

export type EvRegion = {
  code: string
  name: string
  bounds: [number, number, number, number]
  feature: GeoJSON.Feature<GeoJSON.Polygon | GeoJSON.MultiPolygon>
  areaKm2: number
}

/** One spatial join serves both the map and the scope summary. A station on
 * a shared edge contributes to each area but appears once in the result list. */
export function evScope(features: EvChargingFeature[], regions: EvRegion[]) {
  if (!regions.length)
    return {
      stations: { type: 'FeatureCollection', features } as EvChargingFeatureCollection,
      stats: summarizeEvChargingFeatures(features, features.length, null),
      data: null,
      max: 1,
    }
  const positions = new PointGrid(features, (station) => [
    station.geometry.coordinates[0],
    station.geometry.coordinates[1],
  ])
  const order = new Map(features.map((feature, index) => [feature, index]))
  const included = new Set<EvChargingFeature>()
  let max = 1
  let area = 0
  const data: EvBoundaryFeatureCollection = {
    type: 'FeatureCollection',
    features: regions.map((region) => {
      const [west, south, east, north] = region.bounds
      const selected = positions
        .near(region.bounds)
        .filter((station) => {
          const [lng, lat] = station.geometry.coordinates
          return (
            lng >= west && lng <= east && lat >= south && lat <= north && booleanPointInPolygon(station, region.feature)
          )
        })
        .sort((a, b) => order.get(a)! - order.get(b)!)
      selected.forEach((station) => included.add(station))
      const summary = summarizeEvChargingFeatures(selected, features.length, region.areaKm2)
      const metricValue = summary.densityPer1000Km2 ?? 0
      max = Math.max(max, metricValue)
      area += region.areaKm2
      const { code, name } = region
      const properties: EvBoundaryFeatureProperties = {
        ...region.feature.properties,
        ...summary,
        id: code,
        code,
        name,
        boundaryId: code,
        boundaryName: name,
        metricValue,
      }
      return { ...region.feature, id: code, properties }
    }),
  }
  const stations: EvChargingFeatureCollection = {
    type: 'FeatureCollection',
    features: features.filter((f) => included.has(f)),
  }
  return { stations, stats: summarizeEvChargingFeatures(stations.features, features.length, area), data, max }
}

export const EV_AREA_PAINT = { opacity: 0.24, line: '#0284c7', width: 1, lineOpacity: 0.7 } as const
export function evDensityFill(max: number) {
  return [
    'interpolate',
    ['linear'],
    ['coalesce', ['to-number', ['get', 'metricValue']], 0],
    0,
    '#e0f2fe',
    max * 0.5,
    '#38bdf8',
    max,
    '#0369a1',
  ]
}

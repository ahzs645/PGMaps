import type { AirMonitor } from '@/maps/airquality/types'
import type { LegendSection } from '@/lib/mapApps/legend'
import { getScoreDataSourcesForWeights } from '../constants/presets'
import type { ScoreMetricWeightMap } from '../types'

/** Keep the same zoom cut-off, count breaks and logical pixels in MapLibre GL and Native. */
export const indexMonitorStyle = {
  clusterMaxZoom: 14,
  clusterRadius: 40,
  clusterThresholds: [40, 180] as [number, number],
  clusterColors: ['#38bdf8', '#22c55e', '#f59e0b'] as [string, string, string],
  clusterSizes: [20, 30, 40] as [number, number, number],
  pointColor: '#0ea5e9',
  circleOpacity: 1,
  circleStrokeWidth: 0,
}

const [medium, large] = indexMonitorStyle.clusterThresholds
const [smallColor, mediumColor, largeColor] = indexMonitorStyle.clusterColors
export const monitorLegend: LegendSection = {
  title: 'Air monitors',
  columns: 2,
  entries: [
    { label: 'Single', color: indexMonitorStyle.pointColor, symbol: 'point' },
    { label: '2–' + (medium - 1), color: smallColor, symbol: 'point' },
    { label: medium + '–' + (large - 1), color: mediumColor, symbol: 'point' },
    { label: large + '+', color: largeColor, symbol: 'point' },
  ],
}

export function showsIndexMonitors(weights: ScoreMetricWeightMap) {
  return getScoreDataSourcesForWeights(weights).includes('airQuality')
}

export function monitorsInNetworks(monitors: AirMonitor[], networks: readonly string[] | 'all' | undefined) {
  if (!networks?.length) return []
  if (networks === 'all') return monitors
  const selected = new Set(networks)
  return monitors.filter((monitor) => selected.has(monitor.network))
}

export function monitorPoints(monitors: readonly AirMonitor[]): GeoJSON.FeatureCollection<GeoJSON.Point> {
  return {
    type: 'FeatureCollection',
    features: monitors.map(({ id, name, network, longitude, latitude }) => ({
      type: 'Feature',
      geometry: { type: 'Point', coordinates: [longitude, latitude] },
      properties: { id, name, network },
    })),
  }
}

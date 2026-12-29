import { legendHeading } from '@/lib/legendHeading'
import { monitorNetworks } from '@/lib/mapApps/airLegend'
import { pointDensityKeys } from '@/lib/mapApps/densityLegend'
import { useCallback, useEffect, useMemo, useState } from 'react'
import area from '@turf/area'
import bbox from '@turf/bbox'
import bboxPolygon from '@turf/bbox-polygon'
import booleanPointInPolygon from '@turf/boolean-point-in-polygon'
import convex from '@turf/convex'
import { featureCollection, point } from '@turf/helpers'
import { MAP_SIDEBAR_CLASS, MapSectionLayout } from '@/components/layout/MapSectionLayout'
import { dateColumn, numberColumn, textColumn } from '@/components/map/tableColumns'
import { defineTableSource, useMapTable } from '@/components/map/useMapTable'
import { LegendItem, MapGradientLegendItem, MapLegendPanel, MapLegendSection } from '@/components/ui/map-panels'
import { SelectAllActions } from '@/components/ui/text-button'
import { DEFAULT_LOCALE, formatNumber } from '@/lib/format'
import { AirQualityMap } from './components/AirQualityMap'
import { AirQualitySidebar } from './components/AirQualitySidebar'
import { getBoundaryColorRamp } from './constants'
import { useAirQualityData } from './hooks/useAirQualityData'
import { REGION_LEVEL_LABELS, useAirQualityState } from './hooks/useAirQualityState'
import { calculateCorrectedPm25, formatPm25, PM25_UNIT } from './lib/corrections'
import { formatObservedDate, monitorEntryKey, parseObservedDate, uniqueParameters } from './lib/monitorPopup'
import type {
  AirMonitor,
  AirQualityAreaStats,
  AirQualityBoundaryColorMetric,
  AirQualityCorrectionModel,
  AirQualityObservationLayer,
  SensorDensityStats,
} from './types'
import type { AirQualityMapBounds } from './components/AirQualityMap'
import { ToolState } from '@/lib/state/web/ToolState'
import { monitorBindings } from './state/web'

function normalizeLongitude(lon: number): number {
  return ((lon + 540) % 360) - 180
}

function isMonitorInBounds(monitor: AirMonitor, bounds: AirQualityMapBounds | null): boolean {
  if (!bounds) return true

  const lat = monitor.latitude
  const lon = normalizeLongitude(monitor.longitude)
  const west = normalizeLongitude(bounds.west)
  const east = normalizeLongitude(bounds.east)

  const withinLatitude = lat >= bounds.south && lat <= bounds.north
  const withinLongitude = west <= east ? lon >= west && lon <= east : lon >= west || lon <= east

  return withinLatitude && withinLongitude
}

const LOW_COST_NETWORKS = new Set(['PA', 'EGG'])
/** The heatmap layer's own ramp, minus its transparent zero stop. */
type BoundaryPickerFeature = GeoJSON.Feature<
  GeoJSON.Polygon | GeoJSON.MultiPolygon,
  {
    code: string
    name: string
    monitorCount: number
    lowCostDensity: number
    otherDensity: number
    overallDensity: number
    correctedPm25Average: number | null
    rawPm25Average: number | null
    networkCount: number
    colorValue: number | null
    hasColorValue: boolean
  }
>

interface BoundaryLegendStats {
  areaCount: number
  monitoredAreaCount: number
  totalMonitors: number
  maxColorValue: number
}

interface BoundaryRegionStats {
  monitorCount: number
  lowCostCount: number
  otherCount: number
  areaKm2: number
  lowCostDensity: number
  otherDensity: number
  overallDensity: number
  rawPm25Average: number | null
  correctedPm25Average: number | null
  networkCount: number
}

function getMonitorSearchText(monitor: AirMonitor): string {
  return [monitor.name, monitor.network, monitor.city, monitor.province, monitor.parameters.join(' ')]
    .filter(Boolean)
    .join(' ')
    .toLowerCase()
}

function monitorMatchesObservationLayers(
  monitor: AirMonitor,
  observationLayers: AirQualityObservationLayer[],
): boolean {
  if (monitor.network === 'PA') {
    return observationLayers.includes('rawPA') || observationLayers.includes('correctedPA')
  }

  if (monitor.network === 'EGG') {
    return observationLayers.includes('rawEGG') || observationLayers.includes('correctedEGG')
  }

  if (monitor.network === 'FEM' || monitor.network === 'BC ENV') {
    return observationLayers.includes('agencyFEM')
  }

  return true
}

function isMonitorInFeatureBounds(monitor: AirMonitor, bounds: [number, number, number, number]): boolean {
  const [west, south, east, north] = bounds
  return (
    monitor.latitude >= south && monitor.latitude <= north && monitor.longitude >= west && monitor.longitude <= east
  )
}

function isMonitorInRegionFeature(
  monitor: AirMonitor,
  feature: GeoJSON.Feature<GeoJSON.Polygon | GeoJSON.MultiPolygon>,
): boolean {
  return booleanPointInPolygon(point([monitor.longitude, monitor.latitude]), feature)
}

function calculateDensityStats(monitors: AirMonitor[], areaKm2: number): SensorDensityStats | null {
  if (!Number.isFinite(areaKm2) || areaKm2 <= 0) return null

  const totalCount = monitors.length
  const lowCostCount = monitors.filter((monitor) => LOW_COST_NETWORKS.has(monitor.network)).length
  const otherCount = totalCount - lowCostCount

  let actualCoverageKm2 = 0
  if (totalCount >= 3) {
    try {
      const points = featureCollection(monitors.map((monitor) => point([monitor.longitude, monitor.latitude])))
      const hull = convex(points)
      if (hull) {
        actualCoverageKm2 = area(hull) / 1_000_000
      }
    } catch {
      // Ignore hull failures for sparse/invalid point clusters.
    }
  }

  const boundedCoverageKm2 = Math.min(actualCoverageKm2, areaKm2)

  return {
    lowCost: lowCostCount / areaKm2,
    other: otherCount / areaKm2,
    overall: totalCount / areaKm2,
    areaKm2,
    actualCoverageKm2: boundedCoverageKm2,
    coveragePercent: (boundedCoverageKm2 / areaKm2) * 100,
    totalCount,
    lowCostCount,
    otherCount,
  }
}

function average(values: number[]): number | null {
  if (values.length === 0) return null
  return values.reduce((sum, value) => sum + value, 0) / values.length
}

function calculateAreaStats(monitors: AirMonitor[], correctionModel: AirQualityCorrectionModel): AirQualityAreaStats {
  const rawValues: number[] = []
  const correctedValues: number[] = []

  monitors.forEach((monitor) => {
    const correction = calculateCorrectedPm25(monitor, correctionModel)
    if (correction.rawPm25 !== null) rawValues.push(correction.rawPm25)
    if (correction.correctedPm25 !== null) correctedValues.push(correction.correctedPm25)
  })

  return {
    monitorCount: monitors.length,
    pm25MonitorCount: correctedValues.length,
    rawPm25Average: average(rawValues),
    correctedPm25Average: average(correctedValues),
    correctedPm25Min: correctedValues.length ? Math.min(...correctedValues) : null,
    correctedPm25Max: correctedValues.length ? Math.max(...correctedValues) : null,
    networkCount: new Set(monitors.map((monitor) => monitor.network)).size,
  }
}

function createEmptyBoundaryStats(areaKm2: number): BoundaryRegionStats {
  return {
    monitorCount: 0,
    lowCostCount: 0,
    otherCount: 0,
    areaKm2,
    lowCostDensity: 0,
    otherDensity: 0,
    overallDensity: 0,
    rawPm25Average: null,
    correctedPm25Average: null,
    networkCount: 0,
  }
}

function getBoundaryColorValue(stats: BoundaryRegionStats, metric: AirQualityBoundaryColorMetric): number | null {
  switch (metric) {
    case 'sensorCount':
      return stats.monitorCount
    case 'overallDensity':
      return stats.overallDensity
    case 'lowCostDensity':
      return stats.lowCostDensity
    case 'otherDensity':
      return stats.otherDensity
    case 'correctedPm25':
      return stats.correctedPm25Average
    case 'rawPm25':
      return stats.rawPm25Average
    case 'networkCount':
      return stats.networkCount
  }
}

function getBoundaryMetricLabel(metric: AirQualityBoundaryColorMetric): string {
  switch (metric) {
    case 'sensorCount':
      return 'Total sensors'
    case 'overallDensity':
      return 'Sensors per km²'
    case 'lowCostDensity':
      return 'Low-cost sensors per km²'
    case 'otherDensity':
      return 'Other sensors per km²'
    case 'correctedPm25':
      return 'Corrected PM2.5'
    case 'rawPm25':
      return 'Raw PM2.5'
    case 'networkCount':
      return 'Networks'
  }
}

function formatBoundaryMetricValue(value: number, metric: AirQualityBoundaryColorMetric): string {
  if (!Number.isFinite(value)) return 'No data'
  switch (metric) {
    case 'sensorCount':
    case 'networkCount':
      return formatNumber(value)
    case 'overallDensity':
    case 'lowCostDensity':
    case 'otherDensity':
      return value > 0 ? `1 per ${(1 / value).toFixed(1)} km²` : '0'
    case 'correctedPm25':
    case 'rawPm25':
      return formatPm25(value)
  }
}

const pm25Format = (value: number) => formatNumber(value, { maximumFractionDigits: 1 })

/** The corrected column follows the sidebar's correction model. */
function monitorColumns(correctionModel: AirQualityCorrectionModel) {
  return [
    textColumn<AirMonitor>('name', 'Name', (monitor) => monitor.name, { width: 240 }),
    textColumn<AirMonitor>('network', 'Network', (monitor) => monitor.network, { width: 110 }),
    textColumn<AirMonitor>('city', 'City', (monitor) => monitor.city),
    textColumn<AirMonitor>('province', 'Province', (monitor) => monitor.province, { width: 110 }),
    textColumn<AirMonitor>('status', 'Status', (monitor) => monitor.status, { width: 110 }),
    numberColumn<AirMonitor>(
      'rawPm25',
      `Raw PM2.5 (${PM25_UNIT})`,
      (monitor) => calculateCorrectedPm25(monitor, correctionModel).rawPm25,
      { format: pm25Format, width: 150 },
    ),
    numberColumn<AirMonitor>(
      'correctedPm25',
      `Corrected PM2.5 (${PM25_UNIT})`,
      (monitor) => calculateCorrectedPm25(monitor, correctionModel).correctedPm25,
      { format: pm25Format, width: 170 },
    ),
    numberColumn<AirMonitor>('aqhi', 'AQHI', (monitor) => monitor.aqhiValue, { width: 90 }),
    {
      ...dateColumn<AirMonitor>('observed', 'Observed', (monitor) => parseObservedDate(monitor.dateObserved), {
        width: 190,
      }),
      getValue: (monitor: AirMonitor) => formatObservedDate(monitor.dateObserved),
    },
    textColumn<AirMonitor>('parameters', 'Parameters', (monitor) => uniqueParameters(monitor.parameters).join(', ')),
  ]
}

function AirQualityPage() {
  const { monitors, loading, error } = useAirQualityData()
  const { state, actions, studyArea } = useAirQualityState(monitors)
  const {
    searchQuery,
    selectedNetworks,
    observationLayers,
    showHeatmap,
    showPoints,
    basemap,
    correctionModel,
    boundaryColorMetric,
    selectedRegionLevel,
    selectedMonitor,
  } = state
  const { regions: activeStudyAreaRegions, selectedRegion, selectedRegionFeature } = studyArea
  const [mapBounds, setMapBounds] = useState<AirQualityMapBounds | null>(null)

  const selectedRegionBounds = useMemo(() => {
    if (!selectedRegionFeature) return null
    return bbox(selectedRegionFeature)
  }, [selectedRegionFeature])

  const boundaryScopeFeature = useMemo<GeoJSON.FeatureCollection<GeoJSON.Polygon | GeoJSON.MultiPolygon> | null>(() => {
    if (activeStudyAreaRegions.length === 0) return null
    return {
      type: 'FeatureCollection',
      features: activeStudyAreaRegions.map((region) => region.feature),
    }
  }, [activeStudyAreaRegions])

  const boundaryScopeBounds = useMemo<[number, number, number, number] | null>(() => {
    if (activeStudyAreaRegions.length === 0) return null
    return activeStudyAreaRegions.reduce<[number, number, number, number]>(
      (bounds, region) => [
        Math.min(bounds[0], region.bounds[0]),
        Math.min(bounds[1], region.bounds[1]),
        Math.max(bounds[2], region.bounds[2]),
        Math.max(bounds[3], region.bounds[3]),
      ],
      [Infinity, Infinity, -Infinity, -Infinity],
    )
  }, [activeStudyAreaRegions])

  const monitorsInRegionScope = useMemo(() => {
    if (selectedRegionFeature && selectedRegionBounds) {
      return monitors
        .filter((monitor) => isMonitorInFeatureBounds(monitor, selectedRegionBounds))
        .filter((monitor) => isMonitorInRegionFeature(monitor, selectedRegionFeature))
    }

    if (activeStudyAreaRegions.length > 0 && boundaryScopeBounds) {
      return monitors
        .filter((monitor) => isMonitorInFeatureBounds(monitor, boundaryScopeBounds))
        .filter((monitor) =>
          activeStudyAreaRegions.some(
            (region) =>
              isMonitorInFeatureBounds(monitor, region.bounds) && isMonitorInRegionFeature(monitor, region.feature),
          ),
        )
    }

    return monitors
  }, [activeStudyAreaRegions, boundaryScopeBounds, monitors, selectedRegionBounds, selectedRegionFeature])

  const boundaryFilteredMonitors = useMemo(() => {
    const normalizedQuery = searchQuery.trim().toLowerCase()
    return monitors.filter((monitor) => {
      const matchesNetwork = selectedNetworks.includes(monitor.network)
      const matchesObservationLayer = monitorMatchesObservationLayers(monitor, observationLayers)
      const matchesSearch = !normalizedQuery || getMonitorSearchText(monitor).includes(normalizedQuery)
      return matchesNetwork && matchesObservationLayer && matchesSearch
    })
  }, [monitors, observationLayers, searchQuery, selectedNetworks])

  const boundaryStatsByCode = useMemo(() => {
    const statsByCode = new Map<string, BoundaryRegionStats>()
    const rawValuesByCode = new Map<string, number[]>()
    const correctedValuesByCode = new Map<string, number[]>()
    const networksByCode = new Map<string, Set<string>>()

    activeStudyAreaRegions.forEach((region) => {
      statsByCode.set(region.code, createEmptyBoundaryStats(region.areaKm2))
      rawValuesByCode.set(region.code, [])
      correctedValuesByCode.set(region.code, [])
      networksByCode.set(region.code, new Set<string>())
    })
    if (activeStudyAreaRegions.length === 0 || !boundaryScopeBounds) return statsByCode

    boundaryFilteredMonitors
      .filter((monitor) => isMonitorInFeatureBounds(monitor, boundaryScopeBounds))
      .forEach((monitor) => {
        const region = activeStudyAreaRegions.find(
          (candidate) =>
            isMonitorInFeatureBounds(monitor, candidate.bounds) && isMonitorInRegionFeature(monitor, candidate.feature),
        )
        if (region) {
          const stats = statsByCode.get(region.code)
          if (!stats) return

          const correction = calculateCorrectedPm25(monitor, correctionModel)
          stats.monitorCount += 1
          if (LOW_COST_NETWORKS.has(monitor.network)) stats.lowCostCount += 1
          else stats.otherCount += 1
          if (correction.rawPm25 !== null) rawValuesByCode.get(region.code)?.push(correction.rawPm25)
          if (correction.correctedPm25 !== null) correctedValuesByCode.get(region.code)?.push(correction.correctedPm25)
          networksByCode.get(region.code)?.add(monitor.network)
        }
      })

    statsByCode.forEach((stats, code) => {
      stats.lowCostDensity = stats.areaKm2 > 0 ? stats.lowCostCount / stats.areaKm2 : 0
      stats.otherDensity = stats.areaKm2 > 0 ? stats.otherCount / stats.areaKm2 : 0
      stats.overallDensity = stats.areaKm2 > 0 ? stats.monitorCount / stats.areaKm2 : 0
      stats.rawPm25Average = average(rawValuesByCode.get(code) ?? [])
      stats.correctedPm25Average = average(correctedValuesByCode.get(code) ?? [])
      stats.networkCount = networksByCode.get(code)?.size ?? 0
    })

    return statsByCode
  }, [activeStudyAreaRegions, boundaryFilteredMonitors, boundaryScopeBounds, correctionModel])

  const boundaryLegendStats = useMemo<BoundaryLegendStats | null>(() => {
    if (activeStudyAreaRegions.length === 0) return null
    const stats = activeStudyAreaRegions.map(
      (region) => boundaryStatsByCode.get(region.code) ?? createEmptyBoundaryStats(region.areaKm2),
    )
    const colorValues = stats
      .map((item) => getBoundaryColorValue(item, boundaryColorMetric))
      .filter((value): value is number => value !== null && Number.isFinite(value))
    return {
      areaCount: activeStudyAreaRegions.length,
      monitoredAreaCount: stats.filter((item) => item.monitorCount > 0).length,
      totalMonitors: stats.reduce((sum, item) => sum + item.monitorCount, 0),
      maxColorValue: Math.max(0, ...colorValues),
    }
  }, [activeStudyAreaRegions, boundaryColorMetric, boundaryStatsByCode])

  const mapBoundaryFeatures = useMemo<BoundaryPickerFeature[]>(() => {
    return activeStudyAreaRegions.map((region) => {
      const stats = boundaryStatsByCode.get(region.code) ?? createEmptyBoundaryStats(region.areaKm2)
      const colorValue = getBoundaryColorValue(stats, boundaryColorMetric)
      const hasColorValue = colorValue !== null && Number.isFinite(colorValue)
      return {
        type: 'Feature',
        geometry: region.feature.geometry,
        properties: {
          code: region.code,
          name: region.name,
          monitorCount: stats.monitorCount,
          lowCostDensity: stats.lowCostDensity,
          otherDensity: stats.otherDensity,
          overallDensity: stats.overallDensity,
          correctedPm25Average: stats.correctedPm25Average,
          rawPm25Average: stats.rawPm25Average,
          networkCount: stats.networkCount,
          colorValue,
          hasColorValue,
        },
      }
    })
  }, [activeStudyAreaRegions, boundaryColorMetric, boundaryStatsByCode])

  const mapBoundaryFeatureCollection = useMemo(() => {
    return {
      type: 'FeatureCollection',
      features: mapBoundaryFeatures,
    } satisfies GeoJSON.FeatureCollection<GeoJSON.Polygon | GeoJSON.MultiPolygon, BoundaryPickerFeature['properties']>
  }, [mapBoundaryFeatures])

  const filteredMonitors = useMemo(() => {
    const normalizedQuery = searchQuery.trim().toLowerCase()
    return monitorsInRegionScope.filter((monitor) => {
      const matchesNetwork = selectedNetworks.includes(monitor.network)
      const matchesObservationLayer = monitorMatchesObservationLayers(monitor, observationLayers)
      const matchesSearch = !normalizedQuery || getMonitorSearchText(monitor).includes(normalizedQuery)
      return matchesNetwork && matchesObservationLayer && matchesSearch
    })
  }, [monitorsInRegionScope, observationLayers, searchQuery, selectedNetworks])

  const visibleMonitorsInView = useMemo(() => {
    return filteredMonitors.filter((monitor) => isMonitorInBounds(monitor, mapBounds))
  }, [filteredMonitors, mapBounds])

  const boundsAreaFeature = useMemo(() => {
    if (!mapBounds) return null
    const west = normalizeLongitude(mapBounds.west)
    const east = normalizeLongitude(mapBounds.east)
    if (west > east) return null
    return bboxPolygon([west, mapBounds.south, east, mapBounds.north]) as GeoJSON.Feature<GeoJSON.Polygon>
  }, [mapBounds])

  const densityScopeAreaKm2 = useMemo(() => {
    if (selectedRegionFeature) return area(selectedRegionFeature) / 1_000_000
    if (boundaryScopeFeature) {
      return activeStudyAreaRegions.reduce((sum, region) => sum + region.areaKm2, 0)
    }
    if (boundsAreaFeature) return area(boundsAreaFeature) / 1_000_000
    return null
  }, [activeStudyAreaRegions, boundaryScopeFeature, boundsAreaFeature, selectedRegionFeature])

  const densityScopeMonitors = useMemo(() => {
    if (selectedRegionFeature) return filteredMonitors
    if (boundaryScopeFeature) return filteredMonitors
    return visibleMonitorsInView
  }, [boundaryScopeFeature, filteredMonitors, selectedRegionFeature, visibleMonitorsInView])

  const densityStats = useMemo(() => {
    if (densityScopeAreaKm2 === null) return null
    return calculateDensityStats(densityScopeMonitors, densityScopeAreaKm2)
  }, [densityScopeAreaKm2, densityScopeMonitors])

  const areaStats = useMemo(() => {
    return calculateAreaStats(densityScopeMonitors, correctionModel)
  }, [correctionModel, densityScopeMonitors])

  const densityScopeLabel = selectedRegion
    ? `${selectedRegion.levelLabel}: ${selectedRegion.name}`
    : boundaryScopeFeature
      ? `${REGION_LEVEL_LABELS[selectedRegionLevel] ?? selectedRegionLevel} boundaries`
      : 'Current map view'

  const sidebarMonitors = selectedRegion || boundaryScopeFeature ? filteredMonitors : visibleMonitorsInView
  const sidebarMonitorCountLabel =
    selectedRegion || boundaryScopeFeature ? 'monitors in study area' : 'monitors in view'

  useEffect(() => {
    if (!selectedMonitor) return
    const stillVisible = filteredMonitors.some((monitor) => monitor.id === selectedMonitor.id)
    if (!stillVisible) actions.clearMonitor()
  }, [actions, filteredMonitors, selectedMonitor])

  const legendNetworkRows = useMemo(() => {
    const normalizedQuery = searchQuery.trim().toLowerCase()
    return monitorNetworks(
      monitorsInRegionScope
        .filter((monitor) => monitorMatchesObservationLayers(monitor, observationLayers))
        .filter((monitor) => !normalizedQuery || getMonitorSearchText(monitor).includes(normalizedQuery))
        .filter((monitor) => isMonitorInBounds(monitor, mapBounds))
        .map((monitor) => monitor.network),
    ).map((row) => ({ ...row, active: selectedNetworks.includes(row.network) }))
  }, [mapBounds, monitorsInRegionScope, observationLayers, searchQuery, selectedNetworks])
  const showLegend = Boolean(boundaryLegendStats) || showHeatmap || showPoints
  const areasTitle = `${REGION_LEVEL_LABELS[selectedRegionLevel] ?? 'Study'} areas`
  const legend = legendHeading('Legend', [
    ...(boundaryLegendStats ? [areasTitle] : []),
    ...(showHeatmap ? [pointDensityKeys.air.title] : []),
    ...(showPoints ? [NETWORKS_TITLE] : []),
  ])

  const selectLegendNetworks = useCallback(() => {
    actions.setNetworks(Array.from(new Set([...selectedNetworks, ...legendNetworkRows.map((row) => row.network)])))
  }, [actions, legendNetworkRows, selectedNetworks])

  const clearLegendNetworks = useCallback(() => {
    const legendNetworks = new Set(legendNetworkRows.map((row) => row.network))
    actions.setNetworks(selectedNetworks.filter((network) => !legendNetworks.has(network)))
  }, [actions, legendNetworkRows, selectedNetworks])

  const networkActions =
    legendNetworkRows.length > 0 ? (
      <SelectAllActions
        onAll={selectLegendNetworks}
        onNone={clearLegendNetworks}
        allSelected={legendNetworkRows.every((row) => row.active)}
        noneSelected={legendNetworkRows.every((row) => !row.active)}
      />
    ) : null

  const handleBoundsChange = useCallback((bounds: AirQualityMapBounds) => {
    setMapBounds(bounds)
  }, [])

  const tableColumns = useMemo(() => monitorColumns(correctionModel), [correctionModel])
  const tableSources = useMemo(
    () => [
      defineTableSource<AirMonitor>({
        id: 'monitors',
        label: 'Air quality monitors',
        color: '#0284c7',
        shape: 'point',
        rows: filteredMonitors,
        columns: tableColumns,
        getRowId: monitorEntryKey,
        getRowCenter: (monitor) => [monitor.longitude, monitor.latitude],
        status: loading ? 'loading' : error ? 'error' : 'ready',
        emptyMessage: error ?? 'No monitors match the current filters.',
        exportFileName: 'air-quality-monitors',
      }),
    ],
    [error, filteredMonitors, loading, tableColumns],
  )
  const table = useMapTable({
    sources: tableSources,
    selectedRowId: selectedMonitor ? monitorEntryKey(selectedMonitor) : null,
    // selectMonitor toggles, and a table row or a link only ever means "show this one".
    onSelectRow: (monitor: AirMonitor) => {
      if (monitor.id !== selectedMonitor?.id) actions.selectMonitor(monitor)
    },
    // AirQualityMap flies to the selected monitor, which also covers a click on a point.
    flyOnSelect: false,
  })

  const handleBrowseBoundaryClick = useCallback(
    (feature: { code: string }) => {
      actions.selectRegion(feature.code)
    },
    [actions],
  )

  return (
    <MapSectionLayout
      table={table}
      mobilePeekTitle={
        <>
          Air Quality | {sidebarMonitors.length.toLocaleString(DEFAULT_LOCALE)} {sidebarMonitorCountLabel}
        </>
      }
      mobilePeekSubtitle={<>{selectedMonitor?.name || `${selectedNetworks.length} networks selected`}</>}
      sidebar={
        <AirQualitySidebar
          className={MAP_SIDEBAR_CLASS}
          state={state}
          actions={actions}
          monitors={monitorsInRegionScope}
          filteredMonitors={sidebarMonitors}
          visibleMonitorCount={sidebarMonitors.length}
          visibleMonitorCountLabel={sidebarMonitorCountLabel}
          regionLevelOptions={studyArea.levelOptions}
          boundaryLoading={studyArea.loading}
          boundaryError={studyArea.error}
          densityStats={densityStats}
          areaStats={areaStats}
          densityScopeLabel={densityScopeLabel}
          loading={loading}
          error={error}
        />
      }
    >
      <div className="relative h-full">
        <AirQualityMap
          monitors={filteredMonitors}
          selectedMonitor={selectedMonitor}
          selectedRegionFeature={selectedRegionFeature}
          browseBoundaryFeatures={mapBoundaryFeatureCollection}
          browseBoundariesVisible={mapBoundaryFeatures.length > 0}
          selectedBrowseBoundaryCode={selectedRegion?.code ?? null}
          browseBoundaryColorMetric={boundaryColorMetric}
          maxBrowseBoundaryColorValue={boundaryLegendStats?.maxColorValue ?? 0}
          showHeatmap={showHeatmap}
          showPoints={showPoints}
          basemap={basemap}
          correctionModel={correctionModel}
          loading={loading}
          table={table}
          onBoundsChange={handleBoundsChange}
          onMonitorClick={actions.selectMonitor}
          onBrowseBoundaryClick={handleBrowseBoundaryClick}
          onMonitorClear={actions.clearMonitor}
        />

        {showLegend && (
          <MapLegendPanel
            width="sm"
            title={legend.title}
            actions={showPoints && !legend.grouped ? networkActions : undefined}
            collapsible
            defaultCollapsed="mobile"
            contentClassName="space-y-3"
          >
            <div className="space-y-3">
              {boundaryLegendStats && (
                <MapLegendSection
                  title={legend.grouped ? areasTitle : undefined}
                  value={legend.grouped ? boundaryLegendStats.areaCount.toLocaleString(DEFAULT_LOCALE) : undefined}
                >
                  <MapGradientLegendItem
                    colors={getBoundaryColorRamp(boundaryColorMetric)}
                    minLabel={getBoundaryMetricLabel(boundaryColorMetric)}
                    maxLabel={`${formatBoundaryMetricValue(boundaryLegendStats.maxColorValue, boundaryColorMetric)} max`}
                  />
                  <div className="pt-1 text-xs text-muted-foreground">
                    {boundaryLegendStats.monitoredAreaCount.toLocaleString(DEFAULT_LOCALE)} of{' '}
                    {boundaryLegendStats.areaCount.toLocaleString(DEFAULT_LOCALE)} areas have monitors
                  </div>
                  <div className="text-xs text-muted-foreground">
                    {boundaryLegendStats.totalMonitors.toLocaleString(DEFAULT_LOCALE)} monitors in study area
                  </div>
                </MapLegendSection>
              )}

              {showHeatmap && (
                <MapLegendSection
                  title={legend.grouped ? pointDensityKeys.air.title : undefined}
                  className="border-t border-border pt-3 first:border-t-0 first:pt-0"
                >
                  <MapGradientLegendItem {...pointDensityKeys.air.gradient} />
                </MapLegendSection>
              )}

              {showPoints && (
                <MapLegendSection
                  title={legend.grouped ? NETWORKS_TITLE : undefined}
                  value={legend.grouped ? legendNetworkRows.length.toLocaleString(DEFAULT_LOCALE) : undefined}
                  actions={legend.grouped ? networkActions : undefined}
                  className="border-t border-border pt-3 first:border-t-0 first:pt-0"
                >
                  {legendNetworkRows.length > 0 ? (
                    <div className="max-h-40 space-y-1 overflow-y-auto pr-1">
                      {legendNetworkRows.map((row) => (
                        <LegendItem
                          key={row.network}
                          color={row.color}
                          label={row.network}
                          value={row.count.toLocaleString(DEFAULT_LOCALE)}
                          active={row.active}
                          onClick={() => actions.toggleNetwork(row.network)}
                        />
                      ))}
                    </div>
                  ) : (
                    <div className="text-xs text-muted-foreground">No visible network points</div>
                  )}
                </MapLegendSection>
              )}
            </div>
          </MapLegendPanel>
        )}
      </div>
    </MapSectionLayout>
  )
}

/** The Air Quality map, in its own registry (`docs/state-atoms.md`, **Registries**). */
const NETWORKS_TITLE = 'Networks in view'

export default function AirQualitySection() {
  return (
    <ToolState initialValues={monitorBindings}>
      <AirQualityPage />
    </ToolState>
  )
}

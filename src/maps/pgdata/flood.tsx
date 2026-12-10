import { useAtom, useAtomValue } from '@effect/atom-react'
import { useCallback, useMemo, useState } from 'react'
import { AlertTriangle, Waves } from 'lucide-react'
import { textColumn } from '@/components/map/tableColumns'
import { defineTableSource } from '@/components/map/useMapTable'
import { MapClusterLayer, MapPopup } from '@/components/ui/map'
import { MapFillLayer } from '@/components/ui/map-layers'
import {
  InlineAlert,
  KeyValueRows,
  LegendItem,
  MapGradientLegendItem,
  SelectedItemCard,
  SidebarSection,
  ToggleChip,
} from '@/components/ui/map-panels'
import { MapPopupCard } from '@/components/ui/map-popup-card'
import { MobileFeatureCard, ResponsiveFeatureDetail } from '@/components/ui/mobile-feature-card'
import { AppSelect } from '@/components/ui/select'
import { StatGroup } from '@/components/ui/stat-group'
import { ExternalLink } from '@/components/ui/text-button'
import { formatNumber } from '@/lib/format'
import {
  getReturnPeriodScore,
  type FloodPointMode,
  type FloodRiskFilter,
  type FloodStationProperties,
  type FloodStationCollection,
  type FloodStationFeature,
} from './floodData'
import { floodModeAtom, floodReadAtom, floodShownAtom } from './state/flood'
import { useReadStatus } from './state/web'

export { getReturnPeriodScore } from './floodData'

const FLOOD_MODE_OPTIONS: Array<{ value: FloodPointMode; label: string }> = [
  { value: 'current', label: 'Current return periods' },
  { value: 'clever', label: 'CLEVER forecast' },
  { value: 'coffee', label: 'COFFEE forecast' },
]

const FLOOD_RISK_OPTIONS: Array<{ value: FloodRiskFilter; label: string }> = [
  { value: 'all', label: 'All stations' },
  { value: '2y', label: '2-year or higher' },
  { value: '5y', label: '5-year or higher' },
]

function filterByRisk(feature: FloodStationFeature, riskFilter: FloodRiskFilter): boolean {
  if (riskFilter === 'all') return true
  if (riskFilter === '2y') return feature.properties.riskScore >= 2
  return feature.properties.riskScore >= 5
}

const FLOOD_POINT_BUCKETS = [
  { id: 'normal', label: '< 2 year / normal', color: '#38bdf8', test: (score: number) => score >= 0 && score < 2 },
  { id: 'twoyear', label: '2-5 year', color: '#facc15', test: (score: number) => score >= 2 && score < 5 },
  { id: 'fiveyear', label: '5-10 year', color: '#f97316', test: (score: number) => score >= 5 && score < 10 },
  { id: 'tenyear', label: '>= 10 year', color: '#dc2626', test: (score: number) => score >= 10 },
  { id: 'nodata', label: 'No data', color: '#94a3b8', test: (score: number) => score < 0 },
]

// Return periods read like "2-5 year", so both columns sort on the score the map colours by.
const FLOOD_STATION_COLUMNS = [
  textColumn<FloodStationFeature>('name', 'Station', (feature) => feature.properties.name, { width: 260 }),
  textColumn<FloodStationFeature>('basin', 'Basin', (feature) => feature.properties.basin),
  textColumn<FloodStationFeature>(
    'observed',
    'Observed return period',
    (feature) => feature.properties.observedReturnPeriod,
    { getSortValue: (feature) => getReturnPeriodScore(feature.properties.observedReturnPeriod) },
  ),
  textColumn<FloodStationFeature>(
    'forecast',
    'Forecast return period',
    (feature) => feature.properties.forecastReturnPeriod,
    { getSortValue: (feature) => feature.properties.riskScore },
  ),
  textColumn<FloodStationFeature>('reading', 'Reading', (feature) => feature.properties.reading, { width: 130 }),
  textColumn<FloodStationFeature>('forecastMaximum', 'Max forecast', (feature) => feature.properties.forecastMaximum, {
    width: 130,
  }),
  textColumn<FloodStationFeature>('updatedAt', 'Updated', (feature) => feature.properties.updatedAt),
]

export function useFloodData(active: boolean) {
  const [mode, setMode] = useAtom(floodModeAtom)
  const [riskFilter, setRiskFilter] = useState<FloodRiskFilter>('all')
  const [showBasins, setShowBasins] = useState(true)
  const [showStations, setShowStations] = useState(true)
  const { stations, basins } = useAtomValue(floodShownAtom)
  const [selectedStationId, setSelectedStationId] = useState<string | null>(null)
  // The read starts when the tab is open (`miscTabAtom`) and follows the layer chosen.
  const read = useReadStatus(floodReadAtom)
  const loading = active && read.loading
  const error = read.error

  const filteredStations = useMemo(
    () => stations.filter((feature) => filterByRisk(feature, riskFilter)),
    [stations, riskFilter],
  )

  const stationCollection = useMemo<FloodStationCollection>(
    () => ({
      type: 'FeatureCollection',
      features: filteredStations,
    }),
    [filteredStations],
  )

  const selectedStation = useMemo(
    () => stations.find((feature) => feature.properties.id === selectedStationId) ?? null,
    [stations, selectedStationId],
  )

  const highRiskCount = useMemo(
    () => stations.filter((feature) => feature.properties.riskScore >= 2).length,
    [stations],
  )
  const severeRiskCount = useMemo(
    () => stations.filter((feature) => feature.properties.riskScore >= 5).length,
    [stations],
  )
  const basinNames = useMemo(
    () =>
      basins.features
        .map((feature) =>
          String(feature.properties?.basinName ?? feature.properties?.BASIN ?? feature.properties?.basin ?? ''),
        )
        .filter(Boolean)
        .sort(),
    [basins],
  )

  const tableSources = useMemo(
    () =>
      showStations
        ? [
            defineTableSource<FloodStationFeature>({
              id: 'flood-stations',
              label: 'Flood stations',
              color: FLOOD_POINT_BUCKETS[0].color,
              shape: 'point',
              rows: filteredStations,
              columns: FLOOD_STATION_COLUMNS,
              getRowId: (feature) => feature.properties.id,
              getRowCenter: (feature) => [feature.geometry.coordinates[0], feature.geometry.coordinates[1]],
              flyZoom: 11,
              status: error ? 'error' : loading ? 'loading' : 'ready',
              emptyMessage: error ?? undefined,
            }),
          ]
        : [],
    [error, filteredStations, loading, showStations],
  )
  const selectTableRow = useCallback((feature: FloodStationFeature) => setSelectedStationId(feature.properties.id), [])

  return {
    mode,
    setMode,
    riskFilter,
    setRiskFilter,
    showBasins,
    setShowBasins,
    showStations,
    setShowStations,
    stations,
    filteredStations,
    stationCollection,
    basins,
    selectedStation,
    selectedStationId,
    setSelectedStationId,
    tableSources,
    selectedTableRowId: selectedStationId,
    selectTableRow,
    loading,
    error,
    highRiskCount,
    severeRiskCount,
    basinNames,
  }
}

export type FloodState = ReturnType<typeof useFloodData>

export function FloodLayerControls({ flood }: { flood: FloodState }) {
  return (
    <div className="flex flex-wrap gap-2">
      <ToggleChip active={flood.showStations} onClick={() => flood.setShowStations((current) => !current)}>
        {flood.showStations ? 'Hide stations' : 'Show stations'}
      </ToggleChip>
      <ToggleChip active={flood.showBasins} onClick={() => flood.setShowBasins((current) => !current)} tone="cyan">
        {flood.showBasins ? 'Hide basins' : 'Show basins'}
      </ToggleChip>
    </div>
  )
}

export function FloodSidebar({ flood }: { flood: FloodState }) {
  const selected = flood.selectedStation?.properties
  return (
    <SidebarSection title="Flood" icon={Waves} iconClassName="text-sky-600">
      <div className="space-y-4">
        <label className="block text-xs font-medium text-foreground">
          RFC layer
          <AppSelect
            value={flood.mode}
            onValueChange={(value) => flood.setMode(value as FloodPointMode)}
            options={FLOOD_MODE_OPTIONS}
            className="mt-1"
            triggerClassName="h-8 rounded-md text-xs"
          />
        </label>
        <label className="block text-xs font-medium text-foreground">
          Return-period filter
          <AppSelect
            value={flood.riskFilter}
            onValueChange={(value) => flood.setRiskFilter(value as FloodRiskFilter)}
            options={FLOOD_RISK_OPTIONS}
            className="mt-1"
            triggerClassName="h-8 rounded-md text-xs"
          />
        </label>
        <StatGroup
          variant="tiles"
          size="sm"
          columns={2}
          items={[
            { label: 'stations', value: formatNumber(flood.stations.length) },
            { label: 'visible', value: formatNumber(flood.filteredStations.length) },
            { label: '2-year or higher', value: formatNumber(flood.highRiskCount) },
            { label: '5-year or higher', value: formatNumber(flood.severeRiskCount) },
          ]}
        />
        {flood.loading && <InlineAlert loading>Loading BC RFC data...</InlineAlert>}
        {flood.error && <InlineAlert tone="error">{flood.error}</InlineAlert>}
        {selected && (
          <SelectedItemCard
            title={selected.name}
            subtitle={selected.basin}
            rows={[
              { label: 'Observed', value: selected.observedReturnPeriod },
              { label: 'Forecast', value: selected.forecastReturnPeriod },
              { label: 'Reading', value: selected.reading },
              { label: 'Max forecast', value: selected.forecastMaximum },
              { label: 'Updated', value: selected.updatedAt },
            ]}
          />
        )}
        <InlineAlert>
          Historical warning bulletins can be mapped by matching named rivers and regions to existing BCFWA and drought
          basin boundaries. This first layer uses live RFC stations, forecasts, and RFC snow-basin polygons.
        </InlineAlert>
      </div>
    </SidebarSection>
  )
}

function floodStationSourceUrl(station: FloodStationProperties): string {
  return station.hydrographUrl || station.sourceUrl
}

function FloodPopup({ station, onClose }: { station: FloodStationFeature; onClose: () => void }) {
  const props = station.properties
  const sourceUrl = floodStationSourceUrl(props)
  return (
    <MapPopup
      longitude={station.geometry.coordinates[0]}
      latitude={station.geometry.coordinates[1]}
      onClose={onClose}
      className="max-w-xs"
    >
      <MapPopupCard
        title={props.name}
        subtitle={props.id.replace(/^(clever|coffee)-/, '')}
        onClose={onClose}
        actions={sourceUrl ? <ExternalLink href={sourceUrl} /> : undefined}
      >
        <KeyValueRows
          rows={[
            { label: 'Observed', value: props.observedReturnPeriod },
            { label: 'Forecast', value: props.forecastReturnPeriod },
            { label: 'Reading', value: props.reading },
          ]}
        />
      </MapPopupCard>
    </MapPopup>
  )
}

function MobileFloodFeatureCard({ station, onClose }: { station: FloodStationFeature; onClose: () => void }) {
  const props = station.properties
  const sourceUrl = floodStationSourceUrl(props)
  return (
    <MobileFeatureCard cardKey={props.id} title={props.name} subtitle={props.basin} onClose={onClose}>
      <div className="space-y-3">
        <div className="rounded-md border border-border bg-background p-3">
          <KeyValueRows
            rows={[
              { label: 'Observed', value: props.observedReturnPeriod },
              { label: 'Forecast', value: props.forecastReturnPeriod },
              { label: 'Reading', value: props.reading },
              { label: 'Max forecast', value: props.forecastMaximum },
              { label: 'Updated', value: props.updatedAt },
            ]}
          />
        </div>
        {sourceUrl && <ExternalLink href={sourceUrl} variant="button" />}
      </div>
    </MobileFeatureCard>
  )
}

export function FloodLayer({ flood }: { flood: FloodState }) {
  const basinFillColor = useMemo(
    () => [
      'interpolate',
      ['linear'],
      ['coalesce', ['get', 'basinID'], 0],
      1,
      '#38bdf8',
      8,
      '#22c55e',
      15,
      '#f59e0b',
      22,
      '#a78bfa',
      26,
      '#64748b',
    ],
    [],
  )

  const pointCollections = useMemo(
    () =>
      FLOOD_POINT_BUCKETS.map(
        (bucket) =>
          [
            bucket,
            {
              type: 'FeatureCollection' as const,
              features: flood.stationCollection.features.filter((feature) => bucket.test(feature.properties.riskScore)),
            },
          ] as const,
      ).filter(([, collection]) => collection.features.length > 0),
    [flood.stationCollection],
  )

  return (
    <>
      {flood.showBasins && flood.basins.features.length > 0 && (
        <MapFillLayer
          data={flood.basins}
          fillColor={basinFillColor}
          fillOpacity={0.14}
          lineColor={basinFillColor}
          lineOpacity={0.6}
          lineWidth={0.8}
          idProperty="OBJECTID_12"
          visible
        />
      )}
      {flood.showStations &&
        pointCollections.map(([bucket, collection]) => (
          <MapClusterLayer<FloodStationProperties>
            key={bucket.id}
            data={collection}
            pointColor={bucket.color}
            clusterColors={[`${bucket.color}99`, `${bucket.color}cc`, bucket.color]}
            clusterThresholds={[20, 80]}
            onPointClick={(feature) =>
              flood.setSelectedStationId(
                flood.selectedStationId === feature.properties.id ? null : feature.properties.id,
              )
            }
          />
        ))}
      {flood.selectedStation && (
        <ResponsiveFeatureDetail
          popup={<FloodPopup station={flood.selectedStation} onClose={() => flood.setSelectedStationId(null)} />}
          card={
            <MobileFloodFeatureCard station={flood.selectedStation} onClose={() => flood.setSelectedStationId(null)} />
          }
        />
      )}
    </>
  )
}

export function FloodLegend({ flood }: { flood: FloodState }) {
  return (
    <div className="w-full space-y-2 text-xs text-muted-foreground">
      <div className="flex items-center gap-2 font-medium text-foreground">
        <AlertTriangle className="h-3.5 w-3.5 text-amber-500" />
        RFC flood context
      </div>
      {FLOOD_POINT_BUCKETS.slice(0, 4).map((bucket) => (
        <LegendItem
          key={bucket.id}
          color={bucket.color}
          label={bucket.label}
          active={flood.showStations}
          onClick={() => {
            if (!flood.showStations) flood.setShowStations(true)
            else if (bucket.id === 'normal') flood.setRiskFilter('all')
            else if (bucket.id === 'twoyear') flood.setRiskFilter('2y')
            else if (bucket.id === 'fiveyear') flood.setRiskFilter('5y')
          }}
        />
      ))}
      <LegendItem
        color="#60a5fa"
        label="RFC snow-basin polygons"
        active={flood.showBasins}
        swatchShape="square"
        onClick={() => flood.setShowBasins((current) => !current)}
      />
      {flood.showBasins && (
        <div className="px-1">
          <MapGradientLegendItem
            colors={['#38bdf8', '#22c55e', '#f59e0b', '#a78bfa']}
            minLabel="RFC"
            maxLabel="basins"
          />
        </div>
      )}
    </div>
  )
}

export function FloodSourceNotes({ flood }: { flood: FloodState }) {
  const latest = flood.stations
    .map((feature) => feature.properties.updatedAt)
    .filter((value) => value && value !== 'Unknown')[0]
  return (
    <>
      <p>BC River Forecast Centre live ArcGIS layers{latest ? ` updated ${latest}` : ''}.</p>
      <p>
        Advisory history is available from BC RFC bulletins, but polygons are inferred from watershed or basin names
        rather than supplied as historical shapes.
      </p>
      <p>
        Loaded {formatNumber(flood.stations.length)} station records and {formatNumber(flood.basins.features.length)}{' '}
        RFC snow-basin polygons.
      </p>
    </>
  )
}

import { LegendSections } from '@/components/ui/legend-sections'
import { crashTypes, densityScale } from '@/lib/mapApps/thematicLegends'
import { useCallback, useMemo, useState } from 'react'
import { useTimelineState } from '@/hooks/useTimelineState'
import { ShieldAlert } from 'lucide-react'
import { numberColumn, textColumn } from '@/components/map/tableColumns'
import { defineTableSource } from '@/components/map/useMapTable'
import { MapMarker, MarkerContent } from '@/components/ui/map'
import { MapHeatmapLayer } from '@/components/ui/map-layers'
import { MobileFeatureCard } from '@/components/ui/mobile-feature-card'
import {
  InlineAlert,
  KeyValueRows,
  MapGradientLegendItem,
  MapSizeLegend,
  SelectedItemCard,
  SidebarSection,
  ToggleChip,
  type KeyValueRow,
} from '@/components/ui/map-panels'
import { AppSelect } from '@/components/ui/select'
import { StatGroup } from '@/components/ui/stat-group'
import { formatNumber } from '@/lib/format'
import { cn } from '@/lib/utils'
import { formatDate, useJsonManifest } from './shared'

import {
  ICBC_TIMELINE_WINDOW_OPTIONS,
  ICBC_DATASET_HELP,
  getIcbcDatasetLabel,
  getIcbcDatasetLabelById,
  getIcbcCrashTypeColor,
  getIcbcLocationKey,
  getIcbcMarkerSize,
  aggregateIcbcCrashFeatures,
  type IcbcManifest,
  type IcbcCrashProperties,
  type IcbcCrashFeature,
  type IcbcCrashFeatureCollection,
  icbcDensity,
  icbcWeightStops,
  icbcYearCounts,
} from './icbcData'
export { ICBC_TIMELINE_WINDOW_OPTIONS, type IcbcManifest }

const ICBC_LOCATION_COLUMNS = [
  textColumn<IcbcCrashFeature>('location', 'Location', (feature) => feature.properties.location, { width: 260 }),
  textColumn<IcbcCrashFeature>('municipality', 'Municipality', (feature) => feature.properties.municipality),
  numberColumn<IcbcCrashFeature>('crashCount', 'Crashes', (feature) => feature.properties.crashCount, { width: 100 }),
  textColumn<IcbcCrashFeature>('crashType', 'Crash type', (feature) =>
    getIcbcDatasetLabelById(feature.properties.dataset, feature.properties.datasetTitle),
  ),
  textColumn<IcbcCrashFeature>('matchedTo', 'Matched to', (feature) => feature.properties.sourceLocationName, {
    width: 240,
  }),
  textColumn<IcbcCrashFeature>('matchType', 'Match type', (feature) => feature.properties.geocodeMatchType, {
    defaultHidden: true,
  }),
]

export function useIcbcData(
  active: boolean,
  initialDatasetId: string | null,
  initialShowPoints: string | null = null,
  initialShowHeatmap: string | null = null,
) {
  const [selectedDatasetId, setSelectedDatasetIdState] = useState<string | null>(initialDatasetId)
  const [showPoints, setShowPoints] = useState<boolean>(initialShowPoints === '1')
  const [showHeatmap, setShowHeatmap] = useState<boolean>(initialShowHeatmap !== '0')
  const [selectedLocation, setSelectedLocation] = useState<string | null>(null)
  const {
    timelineEnabled,
    setTimelineEnabled,
    timelineDate,
    setTimelineDate,
    timelineWindowSize,
    setTimelineWindowSize,
    disableTimeline,
  } = useTimelineState(1)
  const manifest = useJsonManifest<IcbcManifest>(active ? '/data/icbc/manifest.json' : null)
  const datasets = useMemo(() => manifest.data?.datasets ?? [], [manifest.data])
  const selectedDataset = useMemo(() => {
    if (!datasets.length) return null
    if (selectedDatasetId) {
      const selected = datasets.find((dataset) => dataset.id === selectedDatasetId)
      if (selected) return selected
    }
    return datasets[0]
  }, [datasets, selectedDatasetId])
  // The selection state holds the requested id; the effective id always comes
  // from the resolved dataset, so no state sync is needed when data loads.
  const effectiveDatasetId = selectedDataset?.id ?? null
  const setSelectedDatasetId = useCallback((datasetId: string | null) => {
    setSelectedDatasetIdState(datasetId)
    setSelectedLocation(null)
  }, [])
  const crashes = useJsonManifest<IcbcCrashFeatureCollection>(
    active && selectedDataset ? selectedDataset.geojson : null,
  )
  const carCrashes = useJsonManifest<IcbcCrashFeatureCollection>(
    active && selectedDataset?.id === 'all_crashes' ? '/data/icbc/prince_george_car_crashes.geojson' : null,
  )
  const pedestrianCrashes = useJsonManifest<IcbcCrashFeatureCollection>(
    active && selectedDataset?.id === 'all_crashes' ? '/data/icbc/prince_george_pedestrian_crashes.geojson' : null,
  )
  const cyclistCrashes = useJsonManifest<IcbcCrashFeatureCollection>(
    active && selectedDataset?.id === 'all_crashes' ? '/data/icbc/prince_george_cyclist_crashes.geojson' : null,
  )
  const motorcycleCrashes = useJsonManifest<IcbcCrashFeatureCollection>(
    active && selectedDataset?.id === 'all_crashes' ? '/data/icbc/prince_george_motorcycle_crashes.geojson' : null,
  )
  const rawCrashFeatures = useMemo(() => crashes.data?.features ?? [], [crashes.data])

  const yearStart = manifest.data?.yearStart ?? selectedDataset?.yearStart ?? null
  const yearEnd = manifest.data?.yearEnd ?? selectedDataset?.yearEnd ?? null

  const crashDateRange = useMemo(() => {
    if (yearStart != null && yearEnd != null) {
      return {
        start: new Date(yearStart, 0, 1),
        end: new Date(yearEnd, 0, 1),
      }
    }
    const now = new Date()
    return { start: new Date(now.getFullYear(), 0, 1), end: new Date(now.getFullYear(), 0, 1) }
  }, [yearStart, yearEnd])

  // The scrub defaults to the most recent available year until the user picks
  // one explicitly; deriving it avoids a state write when the timeline opens.
  const effectiveTimelineDate = useMemo(() => {
    if (timelineDate) return timelineDate
    return yearEnd != null ? new Date(yearEnd, 0, 1) : null
  }, [timelineDate, yearEnd])

  const crashFeatures = useMemo(() => {
    return aggregateIcbcCrashFeatures(
      rawCrashFeatures,
      timelineEnabled,
      effectiveTimelineDate,
      timelineWindowSize,
      yearStart,
    )
  }, [rawCrashFeatures, timelineEnabled, effectiveTimelineDate, timelineWindowSize, yearStart])

  const typedCrashFeatures = useMemo(() => {
    if (selectedDataset?.id !== 'all_crashes') return crashFeatures
    return [
      ...aggregateIcbcCrashFeatures(
        carCrashes.data?.features ?? [],
        timelineEnabled,
        effectiveTimelineDate,
        timelineWindowSize,
        yearStart,
      ),
      ...aggregateIcbcCrashFeatures(
        pedestrianCrashes.data?.features ?? [],
        timelineEnabled,
        effectiveTimelineDate,
        timelineWindowSize,
        yearStart,
      ),
      ...aggregateIcbcCrashFeatures(
        cyclistCrashes.data?.features ?? [],
        timelineEnabled,
        effectiveTimelineDate,
        timelineWindowSize,
        yearStart,
      ),
      ...aggregateIcbcCrashFeatures(
        motorcycleCrashes.data?.features ?? [],
        timelineEnabled,
        effectiveTimelineDate,
        timelineWindowSize,
        yearStart,
      ),
    ]
  }, [
    carCrashes.data?.features,
    crashFeatures,
    cyclistCrashes.data?.features,
    motorcycleCrashes.data?.features,
    pedestrianCrashes.data?.features,
    selectedDataset?.id,
    effectiveTimelineDate,
    timelineEnabled,
    timelineWindowSize,
    yearStart,
  ])

  // Per-year totals across the dataset (regardless of current scrub) — used to render the histogram.
  const yearCounts = useMemo(() => icbcYearCounts(rawCrashFeatures), [rawCrashFeatures])

  const selectedCrash = useMemo(() => {
    if (!selectedLocation) return null
    const matches = (feature: IcbcCrashFeature) => getIcbcLocationKey(feature) === selectedLocation
    // A table row is a whole location, which "All crashes" draws as one marker per crash type.
    return typedCrashFeatures.find(matches) ?? crashFeatures.find(matches) ?? null
  }, [crashFeatures, selectedLocation, typedCrashFeatures])
  const maxCrashCount = useMemo(
    () => crashFeatures.reduce((max, feature) => Math.max(max, Number(feature.properties.crashCount) || 0), 0),
    [crashFeatures],
  )
  const totalCrashes = useMemo(
    () => crashFeatures.reduce((sum, feature) => sum + (Number(feature.properties.crashCount) || 0), 0),
    [crashFeatures],
  )
  const tableSources = useMemo(
    () => [
      defineTableSource<IcbcCrashFeature>({
        id: 'icbc-locations',
        label: 'Crash locations',
        color: '#f97316',
        shape: 'point',
        rows: crashFeatures,
        columns: ICBC_LOCATION_COLUMNS,
        getRowId: (feature) => feature.properties.location,
        getRowCenter: (feature) => [feature.geometry.coordinates[0], feature.geometry.coordinates[1]],
        status: crashes.error || manifest.error ? 'error' : crashes.data ? 'ready' : 'loading',
      }),
    ],
    [crashFeatures, crashes.data, crashes.error, manifest.error],
  )
  const selectTableRow = useCallback(
    (feature: IcbcCrashFeature) => setSelectedLocation(getIcbcLocationKey(feature)),
    [],
  )
  const heatmapData = useMemo<GeoJSON.FeatureCollection<GeoJSON.Point>>(
    () => ({
      type: 'FeatureCollection',
      features: crashFeatures.map((feature) => ({
        ...feature,
        properties: {
          ...feature.properties,
          weight: Math.max(1, Number(feature.properties.crashCount) || 1),
        },
      })),
    }),
    [crashFeatures],
  )

  return {
    manifest,
    crashes,
    datasets,
    selectedDataset,
    selectedDatasetId: effectiveDatasetId,
    setSelectedDatasetId,
    showPoints,
    setShowPoints,
    showHeatmap,
    setShowHeatmap,
    selectedLocation,
    setSelectedLocation,
    crashFeatures,
    typedCrashFeatures,
    heatmapData,
    selectedCrash,
    tableSources,
    selectedTableRowId: selectedCrash?.properties.location ?? null,
    selectTableRow,
    maxCrashCount,
    totalCrashes,
    timelineEnabled,
    setTimelineEnabled,
    timelineDate: effectiveTimelineDate,
    setTimelineDate,
    timelineWindowSize,
    setTimelineWindowSize,
    crashDateRange,
    yearCounts,
    disableTimeline,
  }
}

export type IcbcState = ReturnType<typeof useIcbcData>

export function IcbcLayerControls({ icbc }: { icbc: IcbcState }) {
  return (
    <div className="flex flex-wrap items-center gap-1.5">
      <ToggleChip active={icbc.showPoints} onClick={() => icbc.setShowPoints(!icbc.showPoints)}>
        {icbc.showPoints ? 'Hide points' : 'Show points'}
      </ToggleChip>
      <ToggleChip active={icbc.showHeatmap} onClick={() => icbc.setShowHeatmap(!icbc.showHeatmap)} tone="orange">
        Heatmap
      </ToggleChip>
      <ToggleChip active={icbc.timelineEnabled} onClick={() => icbc.setTimelineEnabled(!icbc.timelineEnabled)}>
        Timeline
      </ToggleChip>
    </div>
  )
}

export function IcbcSidebar({
  icbc,
  showSelectedLocation = true,
}: {
  icbc: IcbcState
  showSelectedLocation?: boolean
}) {
  return (
    <>
      <SidebarSection title="ICBC Crash Locations" icon={ShieldAlert} iconClassName="text-rose-600">
        <div className="space-y-3">
          <label className="block text-xs font-medium text-foreground">
            Crash type
            {icbc.selectedDataset ? (
              <AppSelect
                value={icbc.selectedDataset.id}
                onValueChange={icbc.setSelectedDatasetId}
                options={icbc.datasets.map((dataset) => ({
                  value: dataset.id,
                  label: getIcbcDatasetLabel(dataset),
                }))}
                className="mt-1"
                triggerClassName="h-8 rounded-md text-xs"
              />
            ) : (
              <span className="block text-muted-foreground">{icbc.manifest.error ? 'Unavailable' : 'Loading…'}</span>
            )}
          </label>

          <StatGroup
            variant="tiles"
            size="sm"
            columns={3}
            items={[
              { label: 'rows', value: formatNumber(icbc.selectedDataset?.rows, { fallback: '0' }) },
              { label: 'mapped', value: formatNumber(icbc.crashFeatures.length) },
              { label: 'crashes', value: formatNumber(icbc.totalCrashes) },
            ]}
          />

          {icbc.crashes.error && <InlineAlert tone="error">{icbc.crashes.error}</InlineAlert>}
          {icbc.manifest.error && <InlineAlert tone="error">{icbc.manifest.error}</InlineAlert>}
          <InlineAlert>
            {icbc.selectedDataset ? ICBC_DATASET_HELP[icbc.selectedDataset.id] : 'ICBC crash-location summaries.'}{' '}
            Locations are matched to CityPG road-intersection centroids where possible.
          </InlineAlert>
        </div>
      </SidebarSection>

      {showSelectedLocation && <IcbcSelectedLocationSection icbc={icbc} />}
    </>
  )
}

function icbcCrashRows(crash: GeoJSON.Feature<GeoJSON.Point, IcbcCrashProperties>): KeyValueRow[] {
  return [
    { label: 'Crash type', value: getIcbcDatasetLabelById(crash.properties.dataset, crash.properties.datasetTitle) },
    { label: 'Crash count', value: formatNumber(crash.properties.crashCount) },
    { label: 'Matched to', value: crash.properties.sourceLocationName },
  ]
}

export function IcbcSelectedLocationSection({ icbc }: { icbc: IcbcState }) {
  if (!icbc.selectedCrash) return null

  return (
    <SidebarSection title="Selected Location">
      <SelectedItemCard
        title={icbc.selectedCrash.properties.location}
        onClear={() => icbc.setSelectedLocation(null)}
        rows={icbcCrashRows(icbc.selectedCrash)}
      />
    </SidebarSection>
  )
}

export function MobileIcbcFeatureCard({ icbc }: { icbc: IcbcState }) {
  const crash = icbc.selectedCrash
  if (!crash) return null

  return (
    <MobileFeatureCard
      cardKey={getIcbcLocationKey(crash)}
      title={crash.properties.location}
      subtitle={getIcbcDatasetLabelById(crash.properties.dataset, crash.properties.datasetTitle)}
      onClose={() => icbc.setSelectedLocation(null)}
    >
      <div className="rounded-md border border-border bg-background p-3 text-foreground">
        <KeyValueRows rows={icbcCrashRows(crash)} />
      </div>
    </MobileFeatureCard>
  )
}

export function IcbcSourceNotes({ icbc }: { icbc: IcbcState }) {
  return (
    <>
      <p>ICBC exports updated {formatDate(icbc.manifest.data?.generatedAt)}.</p>
      {icbc.selectedDataset && (
        <p>
          {formatNumber(icbc.selectedDataset.geocodedRows)} of {formatNumber(icbc.selectedDataset.rows)} source rows
          have map coordinates.
        </p>
      )}
    </>
  )
}

export function IcbcLayer({ icbc }: { icbc: IcbcState }) {
  return (
    <>
      {icbc.showHeatmap && (
        <MapHeatmapLayer
          data={icbc.heatmapData}
          weight={[
            'interpolate',
            ['linear'],
            ['coalesce', ['get', 'weight'], 1],
            ...icbcWeightStops(icbc.maxCrashCount),
          ]}
          {...icbcDensity}
        />
      )}

      {icbc.showPoints &&
        icbc.typedCrashFeatures.map((feature) => {
          const [longitude, latitude] = feature.geometry.coordinates
          const size = getIcbcMarkerSize(feature.properties.crashCount, icbc.maxCrashCount)
          const color = getIcbcCrashTypeColor(feature.properties.dataset)
          const locationKey = getIcbcLocationKey(feature)
          const selected = icbc.selectedLocation === locationKey

          return (
            <MapMarker
              key={locationKey}
              longitude={longitude}
              latitude={latitude}
              onClick={() => icbc.setSelectedLocation(selected ? null : locationKey)}
            >
              <MarkerContent>
                <div
                  className={cn(
                    'rounded-full border-2 border-white shadow-md transition-transform',
                    selected ? 'scale-125 ring-2 ring-sky-300' : 'hover:brightness-110',
                  )}
                  style={{ width: size, height: size, backgroundColor: color, opacity: selected ? 1 : 0.9 }}
                  title={`${feature.properties.location}: ${formatNumber(feature.properties.crashCount)} crashes`}
                />
              </MarkerContent>
            </MapMarker>
          )
        })}
    </>
  )
}

const density = densityScale('crashes', icbcDensity.colorRamp)

/** The points' key is the data set's own; the density is a second group beside it. */
export function icbcLegendGroups(icbc: IcbcState) {
  return [
    ...(icbc.showPoints ? [getIcbcDatasetLabel(icbc.selectedDataset)] : []),
    ...(icbc.showHeatmap ? [density.title] : []),
  ]
}

export function IcbcLegend({ icbc, grouped }: { icbc: IcbcState; grouped: boolean }) {
  return (
    <div className="w-full space-y-1.5 text-xs text-muted-foreground">
      {icbc.showPoints && (
        <div className="space-y-2">
          {grouped && <div className="font-medium text-foreground">{getIcbcDatasetLabel(icbc.selectedDataset)}</div>}
          <LegendSections sections={[crashTypes]} grouped={false} />
          <MapSizeLegend className="border-t border-border pt-2" minLabel="Small" maxLabel="High" />
        </div>
      )}
      {icbc.showHeatmap && (
        <div className={cn(icbc.showPoints && 'border-t border-border pt-2')}>
          {grouped && <div className="mb-1 font-medium text-foreground">{density.title}</div>}
          <MapGradientLegendItem colors={density.colors} minLabel={density.minLabel} maxLabel={density.maxLabel} />
        </div>
      )}
    </div>
  )
}

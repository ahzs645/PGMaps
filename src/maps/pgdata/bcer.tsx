import { useAtomValue } from '@effect/atom-react'
import { useCallback, useMemo, useState } from 'react'
import { ArrowUpRight, Flame } from 'lucide-react'
import { Link } from 'react-router-dom'
import { numberColumn, textColumn } from '@/components/map/tableColumns'
import { defineTableSource } from '@/components/map/useMapTable'
import { MapClusterLayer, MapPopup } from '@/components/ui/map'
import { MapHeatmapLayer } from '@/components/ui/map-layers'
import {
  InlineAlert,
  KeyValueRows,
  LegendItem,
  SelectedItemCard,
  SidebarSection,
  ToggleChip,
} from '@/components/ui/map-panels'
import { MapPopupCard } from '@/components/ui/map-popup-card'
import { AppSelect } from '@/components/ui/select'
import { MobileFeatureCard } from '@/components/ui/mobile-feature-card'
import { StatGroup } from '@/components/ui/stat-group'
import { DEFAULT_LOCALE, formatNumber } from '@/lib/format'
import {
  type BcerWellProperties,
  type BcerOrientation,
  type BcerOrientationFilter,
  type BcerProductionFilter,
  type BcerWellCollection,
  type BcerWellFeature,
} from './bcerData'
import { bcerReadAtom, bcerWellsAtom } from './state/bcer'
import { useReadStatus } from './state/web'

const NO_WELLS: BcerWellFeature[] = []

// BCER (British Columbia Energy Regulator) oil and gas well data, served as
// statically exported gzipped JSON from the BCER Data Viewer deploy (`src/lib/bcer/`).
// The full viewer (dashboard, well records, operator, area and formation profiles)
// is `/dev/bcer`; this tab is the map layer and links into it.
// Wells cluster in north-east BC (Montney / Peace region); centre the map there.
export const BCER_CENTER: [number, number] = [-121.9, 57.3]
export const BCER_ZOOM = 5

// One shared formatter: the table's search index formats every well's gas values.
const GAS_FORMAT = new Intl.NumberFormat(DEFAULT_LOCALE, { maximumFractionDigits: 0 })

function formatGas(value: number): string {
  if (!Number.isFinite(value) || value <= 0) return '0'
  return GAS_FORMAT.format(value)
}

const BCER_WELL_COLUMNS = [
  textColumn<BcerWellFeature>('name', 'Well', (well) => well.properties.name, { width: 240 }),
  numberColumn<BcerWellFeature>('waNum', 'WA number', (well) => well.properties.waNum, { format: String, width: 110 }),
  textColumn<BcerWellFeature>('operator', 'Operator', (well) => well.properties.operator, { width: 220 }),
  textColumn<BcerWellFeature>(
    'orientation',
    'Orientation',
    (well) => (well.properties.orientation === 'horizontal' ? 'Horizontal' : 'Vertical'),
    { width: 110 },
  ),
  textColumn<BcerWellFeature>('area', 'Area', (well) => well.properties.area),
  textColumn<BcerWellFeature>('formation', 'Formation', (well) => well.properties.formation),
  numberColumn<BcerWellFeature>('gas3Yr', '3-yr gas', (well) => well.properties.gas3Yr, { format: formatGas }),
  numberColumn<BcerWellFeature>('gas5Yr', '5-yr gas', (well) => well.properties.gas5Yr, { format: formatGas }),
  textColumn<BcerWellFeature>('firstProd', 'First production', (well) => well.properties.firstProd, {
    width: 130,
    getSortValue: (well) => (well.properties.firstProd === 'Unknown' ? null : well.properties.firstProdMon),
  }),
  textColumn<BcerWellFeature>('uwi', 'UWI', (well) => well.properties.uwi, { defaultHidden: true, width: 220 }),
]

export const BCER_ORIENTATION_OPTIONS: Array<{ value: BcerOrientationFilter; label: string }> = [
  { value: 'all', label: 'All wells' },
  { value: 'horizontal', label: 'Horizontal' },
  { value: 'vertical', label: 'Vertical' },
]

export const BCER_PRODUCTION_OPTIONS: Array<{ value: BcerProductionFilter; label: string }> = [
  { value: 'all', label: 'All wells' },
  { value: 'producing', label: 'Producing (5-yr gas > 0)' },
]

const BCER_ORIENTATION_BUCKETS: Array<{ id: BcerOrientation; label: string; color: string }> = [
  { id: 'horizontal', label: 'Horizontal', color: '#f97316' },
  { id: 'vertical', label: 'Vertical', color: '#2563eb' },
]

export function useBcerData(active: boolean) {
  const [orientationFilter, setOrientationFilter] = useState<BcerOrientationFilter>('all')
  const [areaFilter, setAreaFilter] = useState<string>('all')
  const [productionFilter, setProductionFilter] = useState<BcerProductionFilter>('all')
  const [showPoints, setShowPoints] = useState(true)
  const [showHeatmap, setShowHeatmap] = useState(false)
  const read = useReadStatus(bcerReadAtom)
  const kept = useAtomValue(bcerWellsAtom)
  const wells = kept?.wells ?? NO_WELLS
  const dashboard = kept?.dashboard ?? null
  const meta = kept?.meta ?? null
  const [selectedWaNum, setSelectedWaNum] = useState<number | null>(null)
  // The read starts when the tab first opens (`miscTabAtom`) and is kept for the page's life.
  const loading = active && read.loading
  const error = read.error

  const areaOptions = useMemo(() => {
    const counts = new Map<string, number>()
    for (const well of wells) {
      counts.set(well.properties.area, (counts.get(well.properties.area) ?? 0) + 1)
    }
    const sorted = [...counts.entries()].sort((a, b) => b[1] - a[1])
    return [
      { value: 'all', label: 'All areas' },
      ...sorted.map(([area, count]) => ({ value: area, label: `${area} (${formatNumber(count)})` })),
    ]
  }, [wells])

  const filteredWells = useMemo(
    () =>
      wells.filter((well) => {
        if (orientationFilter !== 'all' && well.properties.orientation !== orientationFilter) return false
        if (areaFilter !== 'all' && well.properties.area !== areaFilter) return false
        if (productionFilter === 'producing' && well.properties.gas5Yr <= 0) return false
        return true
      }),
    [wells, orientationFilter, areaFilter, productionFilter],
  )

  const filteredCollection = useMemo<BcerWellCollection>(
    () => ({ type: 'FeatureCollection', features: filteredWells }),
    [filteredWells],
  )

  const selectedWell = useMemo(
    () => wells.find((well) => well.properties.waNum === selectedWaNum) ?? null,
    [wells, selectedWaNum],
  )

  const horizontalCount = useMemo(
    () => filteredWells.filter((well) => well.properties.orientation === 'horizontal').length,
    [filteredWells],
  )
  const producingCount = useMemo(
    () => filteredWells.filter((well) => well.properties.gas5Yr > 0).length,
    [filteredWells],
  )

  const tableSources = useMemo(
    () => [
      defineTableSource<BcerWellFeature>({
        id: 'bcer-wells',
        label: 'Oil and gas wells',
        color: BCER_ORIENTATION_BUCKETS[0].color,
        shape: 'point',
        rows: filteredWells,
        columns: BCER_WELL_COLUMNS,
        getRowId: (well) => String(well.properties.waNum),
        getRowCenter: (well) => [well.geometry.coordinates[0], well.geometry.coordinates[1]],
        status: error ? 'error' : loading ? 'loading' : 'ready',
        emptyMessage: error ?? undefined,
      }),
    ],
    [error, filteredWells, loading],
  )
  const selectTableRow = useCallback((well: BcerWellFeature) => setSelectedWaNum(well.properties.waNum), [])

  return {
    orientationFilter,
    setOrientationFilter,
    areaFilter,
    setAreaFilter,
    productionFilter,
    setProductionFilter,
    showPoints,
    setShowPoints,
    showHeatmap,
    setShowHeatmap,
    wells,
    filteredWells,
    filteredCollection,
    areaOptions,
    dashboard,
    meta,
    selectedWell,
    selectedWaNum,
    setSelectedWaNum,
    tableSources,
    selectedTableRowId: selectedWaNum == null ? null : String(selectedWaNum),
    selectTableRow,
    horizontalCount,
    producingCount,
    loading,
    error,
  }
}

export type BcerState = ReturnType<typeof useBcerData>

export function BcerLayerControls({ bcer }: { bcer: BcerState }) {
  return (
    <div className="flex flex-wrap gap-2">
      <ToggleChip active={bcer.showPoints} onClick={() => bcer.setShowPoints((current) => !current)}>
        {bcer.showPoints ? 'Hide wells' : 'Show wells'}
      </ToggleChip>
      <ToggleChip active={bcer.showHeatmap} onClick={() => bcer.setShowHeatmap((current) => !current)} tone="orange">
        Production heatmap
      </ToggleChip>
    </div>
  )
}

export function BcerSidebar({ bcer }: { bcer: BcerState }) {
  return (
    <SidebarSection title="BCER oil & gas wells" icon={Flame} iconClassName="text-orange-600">
      <div className="space-y-4">
        <label className="block text-xs font-medium text-foreground">
          Orientation
          <AppSelect
            value={bcer.orientationFilter}
            onValueChange={(value) => bcer.setOrientationFilter(value as BcerState['orientationFilter'])}
            options={BCER_ORIENTATION_OPTIONS}
            className="mt-1"
            triggerClassName="h-8 rounded-md text-xs"
          />
        </label>
        <label className="block text-xs font-medium text-foreground">
          Area
          <AppSelect
            value={bcer.areaFilter}
            onValueChange={(value) => bcer.setAreaFilter(value)}
            options={bcer.areaOptions}
            className="mt-1"
            triggerClassName="h-8 rounded-md text-xs"
          />
        </label>
        <label className="block text-xs font-medium text-foreground">
          Production
          <AppSelect
            value={bcer.productionFilter}
            onValueChange={(value) => bcer.setProductionFilter(value as BcerState['productionFilter'])}
            options={BCER_PRODUCTION_OPTIONS}
            className="mt-1"
            triggerClassName="h-8 rounded-md text-xs"
          />
        </label>
        <StatGroup
          variant="tiles"
          size="sm"
          columns={2}
          items={[
            { label: 'total wells', value: formatNumber(bcer.wells.length) },
            { label: 'visible', value: formatNumber(bcer.filteredWells.length) },
            { label: 'horizontal', value: formatNumber(bcer.horizontalCount) },
            { label: 'producing', value: formatNumber(bcer.producingCount) },
          ]}
        />
        {bcer.loading && <InlineAlert loading>Loading BCER well data...</InlineAlert>}
        {bcer.error && <InlineAlert tone="error">{bcer.error}</InlineAlert>}
        {bcer.selectedWell && (
          <SelectedItemCard title={bcer.selectedWell.properties.name} subtitle={bcer.selectedWell.properties.operator}>
            <BcerWellDetailRows well={bcer.selectedWell} className="mt-3" />
            <BcerWellRecordLink waNum={bcer.selectedWell.properties.waNum} />
          </SelectedItemCard>
        )}
        <Link
          to="/dev/bcer"
          className="flex items-center justify-between gap-2 rounded-md border px-3 py-2 text-xs font-medium hover:bg-muted"
        >
          Open the BCER well explorer: dashboard, well records, operators, areas and formations
          <ArrowUpRight className="size-3.5 shrink-0" aria-hidden="true" />
        </Link>
      </div>
    </SidebarSection>
  )
}

/** Opens the well's full record (production, completions, gas, drilling) in the explorer. */
function BcerWellRecordLink({ waNum }: { waNum: number }) {
  return (
    <Link
      to={`/dev/bcer?well=${waNum}`}
      className="mt-2 inline-flex items-center gap-1 text-xs font-medium text-primary underline-offset-2 hover:underline"
    >
      Open well record
      <ArrowUpRight className="size-3" aria-hidden="true" />
    </Link>
  )
}

// Shared well attributes rendered in the sidebar, desktop popup, and mobile sheet
// so every surface stays in sync. Optional dates/UWI are hidden when the source
// has no value rather than showing "Unknown" noise.
function BcerWellDetailRows({ well, className }: { well: BcerWellFeature; className?: string }) {
  const props = well.properties
  return (
    <KeyValueRows
      className={className}
      valueMaxWidth={null}
      valueClassName="capitalize"
      rows={[
        { label: 'WA number', value: String(props.waNum) },
        props.uwi ? { label: 'UWI', value: props.uwi } : null,
        { label: 'Orientation', value: props.orientation },
        { label: 'Area', value: props.area },
        { label: 'Formation', value: props.formation },
        props.spud !== 'Unknown' && { label: 'Spud', value: props.spud },
        props.rigRelease !== 'Unknown' && { label: 'Rig release', value: props.rigRelease },
        props.firstProd !== 'Unknown' && { label: 'First production', value: props.firstProd },
        { label: '3-yr gas', value: formatGas(props.gas3Yr) },
        { label: '5-yr gas', value: formatGas(props.gas5Yr) },
      ]}
    />
  )
}

export function BcerLayer({ bcer, isMobile = false }: { bcer: BcerState; isMobile?: boolean }) {
  const pointCollections = useMemo(
    () =>
      BCER_ORIENTATION_BUCKETS.map(
        (bucket) =>
          [
            bucket,
            {
              type: 'FeatureCollection' as const,
              features: bcer.filteredCollection.features.filter(
                (feature) => feature.properties.orientation === bucket.id,
              ),
            },
          ] as const,
      ).filter(([, collection]) => collection.features.length > 0),
    [bcer.filteredCollection],
  )

  return (
    <>
      {bcer.showHeatmap && bcer.filteredCollection.features.length > 0 && (
        <MapHeatmapLayer
          data={bcer.filteredCollection}
          intensityStops={[
            [0, 0.5],
            [6, 1.1],
            [10, 1.6],
          ]}
          radiusStops={[
            [0, 5],
            [6, 16],
            [10, 28],
          ]}
          opacity={0.75}
          colorRamp={[
            [0, 'rgba(249, 115, 22, 0)'],
            [0.2, '#fdba74'],
            [0.45, '#fb923c'],
            [0.7, '#f97316'],
            [1, '#b91c1c'],
          ]}
        />
      )}
      {bcer.showPoints &&
        pointCollections.map(([bucket, collection]) => (
          <MapClusterLayer<BcerWellProperties>
            key={bucket.id}
            data={collection}
            pointColor={bucket.color}
            clusterColors={[`${bucket.color}99`, `${bucket.color}cc`, bucket.color]}
            clusterThresholds={[100, 750]}
            onPointClick={(feature) =>
              bcer.setSelectedWaNum(bcer.selectedWaNum === feature.properties.waNum ? null : feature.properties.waNum)
            }
          />
        ))}
      {bcer.selectedWell && !isMobile && (
        <MapPopup
          longitude={bcer.selectedWell.geometry.coordinates[0]}
          latitude={bcer.selectedWell.geometry.coordinates[1]}
          onClose={() => bcer.setSelectedWaNum(null)}
          className="max-w-xs"
        >
          <MapPopupCard
            title={bcer.selectedWell.properties.name}
            subtitle={bcer.selectedWell.properties.operator}
            onClose={() => bcer.setSelectedWaNum(null)}
          >
            <BcerWellDetailRows well={bcer.selectedWell} />
            <BcerWellRecordLink waNum={bcer.selectedWell.properties.waNum} />
          </MapPopupCard>
        </MapPopup>
      )}
    </>
  )
}

export function MobileBcerFeatureCard({ bcer }: { bcer: BcerState }) {
  const well = bcer.selectedWell
  if (!well) return null

  return (
    <MobileFeatureCard
      cardKey={well.properties.waNum}
      title={well.properties.name}
      subtitle={well.properties.operator}
      onClose={() => bcer.setSelectedWaNum(null)}
    >
      <div className="rounded-md border border-border bg-background p-3 text-foreground">
        <BcerWellDetailRows well={well} />
        <BcerWellRecordLink waNum={well.properties.waNum} />
      </div>
    </MobileFeatureCard>
  )
}

export function BcerLegend({ bcer }: { bcer: BcerState }) {
  return (
    <div className="w-full space-y-1 text-xs text-muted-foreground">
      {BCER_ORIENTATION_BUCKETS.map((bucket) => (
        <LegendItem
          key={bucket.id}
          color={bucket.color}
          label={bucket.label}
          active={bcer.showPoints && (bcer.orientationFilter === 'all' || bcer.orientationFilter === bucket.id)}
          onClick={() => {
            if (!bcer.showPoints) bcer.setShowPoints(true)
            bcer.setOrientationFilter(bcer.orientationFilter === bucket.id ? 'all' : bucket.id)
          }}
        />
      ))}
    </div>
  )
}

export function BcerSourceNotes({ bcer }: { bcer: BcerState }) {
  const currentTo = bcer.meta?.dataCurrentTo ?? bcer.dashboard?.dataCurrentTo
  return (
    <>
      <p>
        British Columbia Energy Regulator well data{currentTo ? `, current to ${currentTo}` : ''}, assembled by George
        Macauley (www.bc-er.ca).
      </p>
      <p>
        Loaded {formatNumber(bcer.wells.length)} wells with surface coordinates
        {bcer.dashboard ? ` of ${formatNumber(bcer.dashboard.totalWells)} total` : ''}.
      </p>
      <p>Served as statically exported gzipped JSON and decompressed in the browser.</p>
      <p>Gas production values are 3-year and 5-year totals as published in the BCER workbook export.</p>
    </>
  )
}

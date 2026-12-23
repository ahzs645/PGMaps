import { useLayoutEffect, useMemo, useState, type ReactNode } from 'react'
import { Download, Flame, RotateCcw, SlidersHorizontal } from 'lucide-react'
import { csvRows } from '@pgmaps/geo-toolkit/export'
import { resizeMap } from '@pgmaps/geo-toolkit/map/map-resize'
import { useFlyToSelection } from '@/components/ui/map-fly-to'
import { Button } from '@/components/ui/button'
import { Map, MapClusterLayer, MapControls, MapMarker, MapScaleBar, MarkerContent, useMap } from '@/components/ui/map'
import {
  DashboardActions,
  DashboardLayoutPicker,
  DashboardWorkspace,
  useDashboardLayout,
} from '@/components/ui/dashboard-workspace'
import { MapPaneLegend } from '@/components/ui/map-key'
import { MapHeatmapLayer } from '@/components/ui/map-layers'
import { InlineAlert, SearchInput, ToggleChip } from '@/components/ui/map-panels'
import { SegmentedControl } from '@/components/ui/segmented-control'
import { AppSelect, workspaceSelectContentClass } from '@/components/ui/select'
import { TilePane } from '@/components/ui/tiled-workspace'
import { ToolbarPopover } from '@/components/ui/toolbar-popover'
import { downloadText } from '@/lib/download'
import { cn } from '@/lib/utils'
import {
  EMPTY_FILTERS,
  SORT_OPTIONS,
  activeFilterCount,
  cleanText,
  filterWells,
  formatValue,
  hasLocation,
  isHorizontal,
  orientationLabel,
  sortWells,
  valueCounts,
  wellTitle,
  type BcerWellFilters,
} from '@/lib/bcer/data'
import type { BcerGasUnit, BcerSort, BcerWell } from '@/lib/bcer/types'
import { COLOR_MODE_OPTIONS, wellColoring, type ColorMode } from './mapColors'
import type { BcerNav } from './nav'
import { WellDetail } from './WellDetail'
import { WellTable } from './WellTable'
import { BCER_WELLS, BCER_WELLS_COLUMNS, BCER_WELL_RECORD_COLUMNS, type WellsPane } from './wellsWorkspace'

const BC_NORTHEAST: [number, number] = [-121.9, 57.3]

const ORIENTATION_OPTIONS = [
  { value: 'all', label: 'All' },
  { value: 'horizontal', label: 'Horizontal' },
  { value: 'vertical', label: 'Vertical' },
] as const

/** The filters behind "More filters"; its button counts the ones in use. */
const MORE_FILTERS = [
  'waFrom',
  'waTo',
  'uwi',
  'spudFrom',
  'spudTo',
  'rigRelFrom',
  'rigRelTo',
  'firstProdFrom',
  'firstProdTo',
] as const

const SELECTED_CLASS = { label: 'Selected well', color: '#e11d48' }

// On a desktop each field's own value says what it is, so its name stays for screen readers only.
const FILTER_LABEL = 'block min-w-0 text-xs font-medium'
const FILTER_NAME = 'mb-1 block lg:sr-only'

type WellPoint = GeoJSON.Feature<GeoJSON.Point, { waNum: number; color: string; weight: number }>

function SelectedWellMarker({ well }: { well: BcerWell }) {
  const { map } = useMap()
  const longitude = well.surfLon as number
  const latitude = well.surfLat as number
  // Opening details narrows the map. Measure it before the camera targets the new centre.
  useLayoutEffect(() => {
    if (map) resizeMap(map)
  }, [map])
  useFlyToSelection(
    { longitude, latitude },
    { mode: 'ease', zoom: Math.max(map?.getZoom() ?? 11, 11), focusKey: well.waNum },
  )
  return (
    <MapMarker longitude={longitude} latitude={latitude} anchor="center">
      <MarkerContent>
        <span
          aria-label={`Selected well WA ${well.waNum}`}
          className="block size-5 rounded-full border-[3px] border-white bg-rose-600 shadow-md"
        />
      </MarkerContent>
    </MapMarker>
  )
}

function monthField(label: string, value: string, onChange: (value: string) => void) {
  return (
    <label className="block min-w-0 text-xs font-medium">
      {label}
      <input
        type="month"
        value={value}
        onChange={(event) => onChange(event.target.value)}
        className="mt-1 h-8 w-full min-w-0 rounded-md border border-input bg-background px-2 text-base md:text-xs"
      />
    </label>
  )
}

function textField(label: string, value: string, onChange: (value: string) => void, placeholder?: string) {
  return (
    <label className="block min-w-0 text-xs font-medium">
      {label}
      <input
        type="text"
        value={value}
        placeholder={placeholder}
        onChange={(event) => onChange(event.target.value)}
        className="mt-1 h-8 w-full min-w-0 rounded-md border border-input bg-background px-2 text-base md:text-xs"
      />
    </label>
  )
}

export function WellsView({
  wells,
  loading,
  error,
  retry,
  selectedWa,
  nav,
  unit,
  onUnitChange,
  dataCurrentTo,
}: {
  wells: readonly BcerWell[]
  loading: boolean
  error: string | null
  retry: () => void
  selectedWa: number | null
  nav: BcerNav
  unit: BcerGasUnit
  onUnitChange: (unit: BcerGasUnit) => void
  dataCurrentTo?: string
}) {
  const [filters, setFilters] = useState<BcerWellFilters>(EMPTY_FILTERS)
  const [colorMode, setColorMode] = useState<ColorMode>('orientation')
  const [showHeatmap, setShowHeatmap] = useState(false)
  const layout = useDashboardLayout(BCER_WELLS)
  const set = <K extends keyof BcerWellFilters>(key: K, value: BcerWellFilters[K]) => {
    setFilters((current) => ({ ...current, [key]: value }))
  }

  const areaOptions = useMemo(
    () => [
      { value: 'all', label: 'All areas' },
      ...valueCounts(wells.map((well) => well.areaDesc)).map((item) => ({
        value: item.value,
        label: `${item.value} (${item.count.toLocaleString('en-CA')})`,
      })),
    ],
    [wells],
  )
  const formationOptions = useMemo(
    () => [
      { value: 'all', label: 'All formations' },
      ...valueCounts(wells.map((well) => well.formDesc)).map((item) => ({
        value: item.value,
        label: `${item.value} (${item.count.toLocaleString('en-CA')})`,
      })),
    ],
    [wells],
  )

  const filtered = useMemo(() => sortWells(filterWells(wells, filters), filters.sort), [wells, filters])
  const located = useMemo(() => filtered.filter(hasLocation), [filtered])
  const coloring = useMemo(() => wellColoring(colorMode, located), [colorMode, located])
  // One collection for the life of the page: filters and colours update it in place, so the
  // layer never leaves the map while a choice changes.
  const points = useMemo<GeoJSON.FeatureCollection<GeoJSON.Point, WellPoint['properties']>>(
    () => ({
      type: 'FeatureCollection',
      features: located.map((well) => ({
        type: 'Feature',
        geometry: { type: 'Point', coordinates: [well.surfLon as number, well.surfLat as number] },
        properties: {
          waNum: well.waNum,
          color: coloring.colorOf(well),
          // Log scale keeps a handful of very high producers from washing out the heatmap.
          weight: well.gasProd5Yr > 0 ? Math.log10(well.gasProd5Yr + 1) : 0,
        },
      })),
    }),
    [coloring, located],
  )
  const selected = useMemo(() => wells.find((well) => well.waNum === selectedWa) ?? null, [selectedWa, wells])
  const marked = selected && hasLocation(selected) ? selected : null
  const unmapped = filtered.length - located.length
  const horizontal = useMemo(() => filtered.filter((well) => isHorizontal(well.orientation)).length, [filtered])
  const active = activeFilterCount(filters)

  const exportCsv = () => {
    const header = ['WA number', 'Well', 'Operator', 'Operator ID', 'UWI', 'Area', 'Formation', 'Orientation']
    const rest = [
      'Spud',
      'Rig release',
      'First production',
      'Latitude',
      'Longitude',
      '3-yr gas (000 m3)',
      '5-yr gas (000 m3)',
    ]
    downloadText(
      csvRows([
        [...header, ...rest],
        ...filtered.map((well) => [
          well.waNum,
          wellTitle(well),
          cleanText(well.operator),
          well.operatorId,
          (well.uwiList ?? []).join(' '),
          cleanText(well.areaDesc),
          cleanText(well.formDesc),
          orientationLabel(well.orientation),
          well.spudMon,
          well.rigRelMon,
          well.firstProdMon,
          well.surfLat,
          well.surfLon,
          well.gasProd3Yr,
          well.gasProd5Yr,
        ]),
      ]),
      'bcer-wells.csv',
      'text/csv',
    )
  }

  // The table's own row of filters. They move up beside the search while the table is hidden.
  const tableFilters = (
    <>
      <SegmentedControl
        label="Orientation"
        size="sm"
        fullWidth={false}
        value={filters.orientation}
        onChange={(value) => set('orientation', value)}
        options={ORIENTATION_OPTIONS}
      />
      <ToggleChip active={filters.producingOnly} onClick={() => set('producingOnly', !filters.producingOnly)}>
        Producing only
      </ToggleChip>
      <ToolbarPopover
        label="More filters"
        icon={<SlidersHorizontal className="size-3.5" aria-hidden="true" />}
        caption={<span className="[@container(max-width:32rem)]:sr-only">More filters</span>}
        count={MORE_FILTERS.filter((key) => filters[key].trim()).length}
        variant="ghost"
        buttonSize="sm"
        align="end"
        width={320}
      >
        <div className="grid grid-cols-2 gap-2 p-3">
          {textField('WA from', filters.waFrom, (value) => set('waFrom', value))}
          {textField('WA to', filters.waTo, (value) => set('waTo', value))}
          <div className="col-span-2">
            {textField('UWI', filters.uwi, (value) => set('uwi', value), 'e.g. 100083208317W600')}
          </div>
          {monthField('Spud from', filters.spudFrom, (value) => set('spudFrom', value))}
          {monthField('Spud to', filters.spudTo, (value) => set('spudTo', value))}
          {monthField('Rig release from', filters.rigRelFrom, (value) => set('rigRelFrom', value))}
          {monthField('Rig release to', filters.rigRelTo, (value) => set('rigRelTo', value))}
          {monthField('First production from', filters.firstProdFrom, (value) => set('firstProdFrom', value))}
          {monthField('First production to', filters.firstProdTo, (value) => set('firstProdTo', value))}
        </div>
      </ToolbarPopover>
      {active > 0 && (
        <Button
          variant="ghost"
          size="sm"
          title="Clear filters"
          onClick={() => setFilters({ ...EMPTY_FILTERS, sort: filters.sort })}
        >
          <RotateCcw className="size-3.5" aria-hidden="true" />
          <span className="[@container(max-width:40rem)]:sr-only">
            Clear {active} {active === 1 ? 'filter' : 'filters'}
          </span>
        </Button>
      )}
    </>
  )

  const contents: Record<WellsPane, ReactNode> = {
    map: (
      <TilePane
        title="Well map"
        className="p-2"
        heading={
          <label className="flex min-w-0 items-center gap-2 pl-1 text-xs font-medium">
            <span className={cn('shrink-0 max-sm:sr-only', selectedWa != null && 'max-xl:sr-only')}>Colour by</span>
            <AppSelect
              value={colorMode}
              onValueChange={(value) => setColorMode(value as ColorMode)}
              options={COLOR_MODE_OPTIONS}
              className="w-44 min-w-0"
              contentClassName={workspaceSelectContentClass}
              triggerClassName="h-8 rounded-md text-xs"
            />
          </label>
        }
        actions={
          <ToggleChip active={showHeatmap} onClick={() => setShowHeatmap((current) => !current)} tone="orange">
            Production heatmap
          </ToggleChip>
        }
        help={
          unmapped > 0
            ? `${formatValue(unmapped, 0)} ${unmapped === 1 ? 'well appears' : 'wells appear'} only in the table because surface coordinates are missing.`
            : undefined
        }
      >
        {() => (
          <div className="relative min-h-0 flex-1 overflow-hidden rounded-lg border">
            <Map
              center={BC_NORTHEAST}
              zoom={5}
              controls={<MapControls position="top-right" showZoom showCompass={false} />}
            >
              <MapScaleBar position="bottom-left" />
              {showHeatmap && (
                <MapHeatmapLayer
                  data={points}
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
              <MapClusterLayer<WellPoint['properties']>
                data={points}
                pointColor={['get', 'color']}
                clusterColors={['#94a3b899', '#64748bcc', '#334155']}
                clusterThresholds={[100, 750]}
                onPointClick={(feature) => nav.well(feature.properties.waNum)}
              />
              {marked && <SelectedWellMarker well={marked} />}
              <MapPaneLegend
                legend={{
                  title: 'Map',
                  items: marked ? [...coloring.classes, SELECTED_CLASS] : coloring.classes,
                }}
              />
            </Map>
          </div>
        )}
      </TilePane>
    ),
    table: (
      <WellTable
        fill
        className="rounded-xl bg-card"
        label="Oil and gas wells"
        fileName="bcer-wells"
        wells={filtered}
        nav={nav}
        selectedWa={selectedWa}
        loading={loading}
        error={error}
        linkRows
        toolbarFilters={tableFilters}
      />
    ),
    record: selectedWa != null && (
      <WellDetail
        key={selectedWa}
        waNum={selectedWa}
        wells={wells}
        unit={unit}
        onUnitChange={onUnitChange}
        nav={nav}
        dataCurrentTo={dataCurrentTo}
        onClose={() => nav.well(null)}
      />
    ),
  }

  return (
    <section aria-label="Well browser" className="flex min-h-0 min-w-0 flex-1 flex-col gap-3">
      <DashboardActions width={640}>
        <span className="mr-auto flex items-center gap-2 lg:mr-0" aria-live="polite">
          <h2 className="flex items-center gap-1.5 text-sm font-semibold tabular-nums">
            <Flame className="size-4 text-orange-600" aria-hidden="true" />
            {formatValue(filtered.length, 0)} {filtered.length === 1 ? 'well' : 'wells'}
          </h2>
          <span className="text-xs tabular-nums text-muted-foreground">{formatValue(horizontal, 0)} horizontal</span>
        </span>
        <Button variant="ghost" size="sm" onClick={exportCsv} disabled={!filtered.length}>
          <Download className="size-3.5" aria-hidden="true" />
          CSV
        </Button>
        <DashboardLayoutPicker config={BCER_WELLS} layout={layout} label="Wells layout" />
      </DashboardActions>

      <div className="grid shrink-0 grid-cols-2 items-end gap-2 rounded-xl border bg-card p-2 [container-type:inline-size] lg:grid-cols-[2fr_repeat(4,minmax(0,1fr))]">
        <label className={cn(FILTER_LABEL, 'col-span-full lg:col-span-1')}>
          <span className={FILTER_NAME}>Search wells</span>
          <SearchInput
            value={filters.text}
            onChange={(event) => set('text', event.target.value)}
            placeholder="Well name or WA number (% or * as wildcards)"
            aria-label="Search wells by name or WA number"
            className="h-8 rounded-md py-1 font-normal md:text-xs"
          />
        </label>
        <label className={FILTER_LABEL}>
          <span className={FILTER_NAME}>Area</span>
          <AppSelect
            value={filters.area}
            onValueChange={(value) => set('area', value)}
            options={areaOptions}
            triggerTitle="Area"
            triggerClassName="h-8 rounded-md text-xs"
          />
        </label>
        <label className={FILTER_LABEL}>
          <span className={FILTER_NAME}>Formation</span>
          <AppSelect
            value={filters.formation}
            onValueChange={(value) => set('formation', value)}
            options={formationOptions}
            triggerTitle="Formation"
            triggerClassName="h-8 rounded-md text-xs"
          />
        </label>
        <label className={FILTER_LABEL}>
          <span className={FILTER_NAME}>Operator</span>
          <SearchInput
            value={filters.operator}
            onChange={(event) => set('operator', event.target.value)}
            placeholder="Operator or abbreviation"
            title="Operator name or abbreviation"
            className="h-8 rounded-md py-1 font-normal md:text-xs"
          />
        </label>
        <label className={FILTER_LABEL}>
          <span className={FILTER_NAME}>Sort</span>
          <AppSelect
            value={filters.sort}
            onValueChange={(value) => set('sort', value as BcerSort)}
            options={SORT_OPTIONS}
            triggerTitle="Sort"
            triggerClassName="h-8 rounded-md text-xs"
          />
        </label>
        {layout.hidden.includes('table') && (
          <div className="col-span-full hidden flex-wrap items-center gap-1 lg:flex">{tableFilters}</div>
        )}
      </div>

      {error && (
        <InlineAlert tone="error" title="BCER well index unavailable">
          {error}
          <Button variant="outline" size="sm" className="ml-2" onClick={retry}>
            Retry
          </Button>
        </InlineAlert>
      )}

      <DashboardWorkspace
        columns={selectedWa == null ? BCER_WELLS_COLUMNS : BCER_WELL_RECORD_COLUMNS}
        contents={contents}
        layout={layout}
        alsoHidden={selectedWa == null ? ['record'] : []}
        storageSuffix={selectedWa == null ? '' : ':record'}
      />
    </section>
  )
}

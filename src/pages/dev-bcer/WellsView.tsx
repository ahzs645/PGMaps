import { useMemo, useState } from 'react'
import { Download, Flame, RotateCcw, SlidersHorizontal } from 'lucide-react'
import { csvRows } from '@pgmaps/geo-toolkit/export'
import { numberColumn, textColumn } from '@/components/map/tableColumns'
import { MapTableSwitch } from '@/components/map/MapTableSwitch'
import { defineTableSource, MapTableBridge, useMapTable } from '@/components/map/useMapTable'
import { Button } from '@/components/ui/button'
import { Map, MapClusterLayer, MapControls, MapMarker, MapScaleBar, MarkerContent } from '@/components/ui/map'
import { MapHeatmapLayer } from '@/components/ui/map-layers'
import { InlineAlert, LegendItem, SearchInput, ToggleChip } from '@/components/ui/map-panels'
import { PaginationControls } from '@/components/ui/pagination-controls'
import { EmptyHint, ListHeader, ListState, ResultRow } from '@/components/ui/result-list'
import { SegmentedControl } from '@/components/ui/segmented-control'
import { AppSelect } from '@/components/ui/select'
import { downloadText } from '@/lib/download'
import {
  EMPTY_FILTERS,
  SORT_OPTIONS,
  activeFilterCount,
  cleanText,
  filterWells,
  formatMonth,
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

const PAGE_SIZE = 25
const BC_NORTHEAST: [number, number] = [-121.9, 57.3]

const WELL_COLUMNS = [
  numberColumn<BcerWell>('waNum', 'WA number', (well) => well.waNum, { format: String, width: 110 }),
  textColumn<BcerWell>('name', 'Well', (well) => wellTitle(well), { width: 240 }),
  textColumn<BcerWell>('operator', 'Operator', (well) => cleanText(well.operator), { width: 220 }),
  textColumn<BcerWell>('orientation', 'Orientation', (well) => orientationLabel(well.orientation), { width: 110 }),
  textColumn<BcerWell>('area', 'Area', (well) => cleanText(well.areaDesc)),
  textColumn<BcerWell>('formation', 'Formation', (well) => cleanText(well.formDesc)),
  numberColumn<BcerWell>('gas3Yr', '3-yr gas (000 m³)', (well) => well.gasProd3Yr, {
    format: (value) => formatValue(value, 0),
  }),
  numberColumn<BcerWell>('gas5Yr', '5-yr gas (000 m³)', (well) => well.gasProd5Yr, {
    format: (value) => formatValue(value, 0),
  }),
  textColumn<BcerWell>('spud', 'Spud', (well) => formatMonth(well.spudMon), {
    width: 110,
    getSortValue: (well) => well.spudMon,
  }),
  textColumn<BcerWell>('firstProd', 'First production', (well) => formatMonth(well.firstProdMon), {
    width: 130,
    getSortValue: (well) => well.firstProdMon,
  }),
  textColumn<BcerWell>('uwi', 'UWI', (well) => (well.uwiList ?? []).join(', '), { defaultHidden: true, width: 220 }),
]

const ORIENTATION_OPTIONS = [
  { value: 'all', label: 'All' },
  { value: 'horizontal', label: 'Horizontal' },
  { value: 'vertical', label: 'Vertical' },
] as const

type WellPoint = GeoJSON.Feature<GeoJSON.Point, { waNum: number; color: string; weight: number }>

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
  const [moreOpen, setMoreOpen] = useState(false)
  const [page, setPage] = useState(0)
  const [colorMode, setColorMode] = useState<ColorMode>('orientation')
  const [showHeatmap, setShowHeatmap] = useState(false)
  const set = <K extends keyof BcerWellFilters>(key: K, value: BcerWellFilters[K]) => {
    setFilters((current) => ({ ...current, [key]: value }))
    setPage(0)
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
  const pageCount = Math.max(1, Math.ceil(filtered.length / PAGE_SIZE))
  const shownPage = Math.min(page, pageCount - 1)
  const pageRows = filtered.slice(shownPage * PAGE_SIZE, shownPage * PAGE_SIZE + PAGE_SIZE)
  const horizontal = useMemo(() => filtered.filter((well) => isHorizontal(well.orientation)).length, [filtered])
  const active = activeFilterCount(filters)

  const sources = useMemo(
    () => [
      defineTableSource<BcerWell>({
        id: 'wells',
        label: 'Oil and gas wells',
        color: '#f97316',
        shape: 'point',
        rows: located,
        columns: WELL_COLUMNS,
        getRowId: (well) => String(well.waNum),
        getRowCenter: (well) => [well.surfLon as number, well.surfLat as number],
        flyZoom: 11,
        status: error ? 'error' : loading ? 'loading' : 'ready',
        emptyMessage: error ?? undefined,
        exportFileName: 'bcer-wells',
      }),
    ],
    [error, loading, located],
  )
  const table = useMapTable({
    sources,
    selectedRowId: selectedWa == null ? null : String(selectedWa),
    onSelectRow: (well: BcerWell) => nav.well(well.waNum),
    fill: true,
  })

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

  return (
    <div className="grid items-start gap-3 p-3 lg:grid-cols-[clamp(340px,34vw,500px)_minmax(0,1fr)]">
      <section aria-label="Well browser" className="min-w-0 space-y-3 rounded-xl border bg-card p-3">
        <div className="flex items-center justify-between gap-3">
          <h2 className="flex items-center gap-2 text-base font-semibold">
            <Flame className="size-4 text-orange-600" aria-hidden="true" />
            Wells
          </h2>
          <MapTableSwitch table={table} label="Show wells as" />
        </div>

        <div
          hidden={Boolean(table.activeSource)}
          className="relative h-80 overflow-hidden rounded-lg border lg:h-[380px]"
        >
          <Map
            center={BC_NORTHEAST}
            zoom={5}
            controls={<MapControls position="top-right" showZoom showCompass={false} />}
            deferResize={table.deferResize}
          >
            <MapTableBridge table={table} />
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
            {selected && hasLocation(selected) && (
              <MapMarker longitude={selected.surfLon as number} latitude={selected.surfLat as number} anchor="center">
                <MarkerContent>
                  <span
                    aria-label={`Selected well WA ${selected.waNum}`}
                    className="block size-5 rounded-full border-[3px] border-white bg-rose-600 shadow-md"
                  />
                </MarkerContent>
              </MapMarker>
            )}
          </Map>
        </div>
        {table.activeSource && (
          <div className="h-80 overflow-hidden rounded-lg border lg:h-[380px]">{table.layout.bottomPane}</div>
        )}

        <div className="flex flex-wrap items-center gap-2">
          <label className="flex min-w-0 flex-1 items-center gap-2 text-xs font-medium">
            Colour by
            <AppSelect
              value={colorMode}
              onValueChange={(value) => setColorMode(value as ColorMode)}
              options={COLOR_MODE_OPTIONS}
              className="min-w-0 flex-1"
              triggerClassName="h-8 rounded-md text-xs"
            />
          </label>
          <ToggleChip active={showHeatmap} onClick={() => setShowHeatmap((current) => !current)} tone="orange">
            Production heatmap
          </ToggleChip>
        </div>
        <div
          role="group"
          aria-label="Map legend"
          className="flex flex-wrap gap-x-3 gap-y-1 text-xs text-muted-foreground"
        >
          {coloring.classes.map((item) => (
            <LegendItem key={item.label} color={item.color} label={item.label} />
          ))}
          {selected && <LegendItem color="#e11d48" label="Selected well" />}
        </div>

        <SearchInput
          value={filters.text}
          onChange={(event) => set('text', event.target.value)}
          placeholder="Well name or WA number (% or * as wildcards)"
          aria-label="Search wells by name or WA number"
        />
        <div className="grid grid-cols-2 gap-2">
          <label className="block min-w-0 text-xs font-medium">
            Area
            <AppSelect
              value={filters.area}
              onValueChange={(value) => set('area', value)}
              options={areaOptions}
              className="mt-1"
              triggerClassName="h-8 rounded-md text-xs"
            />
          </label>
          <label className="block min-w-0 text-xs font-medium">
            Formation
            <AppSelect
              value={filters.formation}
              onValueChange={(value) => set('formation', value)}
              options={formationOptions}
              className="mt-1"
              triggerClassName="h-8 rounded-md text-xs"
            />
          </label>
          {textField('Operator', filters.operator, (value) => set('operator', value), 'Name or abbreviation')}
          <label className="block min-w-0 text-xs font-medium">
            Sort
            <AppSelect
              value={filters.sort}
              onValueChange={(value) => set('sort', value as BcerSort)}
              options={SORT_OPTIONS}
              className="mt-1"
              triggerClassName="h-8 rounded-md text-xs"
            />
          </label>
        </div>
        <div className="flex flex-wrap items-center gap-2">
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
          <Button variant="ghost" size="sm" aria-expanded={moreOpen} onClick={() => setMoreOpen((open) => !open)}>
            <SlidersHorizontal className="size-3.5" aria-hidden="true" />
            {moreOpen ? 'Fewer filters' : 'More filters'}
          </Button>
          {active > 0 && (
            <Button
              variant="ghost"
              size="sm"
              onClick={() => {
                setFilters({ ...EMPTY_FILTERS, sort: filters.sort })
                setPage(0)
              }}
            >
              <RotateCcw className="size-3.5" aria-hidden="true" />
              Clear {active} {active === 1 ? 'filter' : 'filters'}
            </Button>
          )}
        </div>
        {moreOpen && (
          <div className="grid grid-cols-2 gap-2 rounded-lg border bg-background p-2.5">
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
        )}

        {error && (
          <InlineAlert tone="error" title="BCER well index unavailable">
            {error}
            <Button variant="outline" size="sm" className="ml-2" onClick={retry}>
              Retry
            </Button>
          </InlineAlert>
        )}
        <ListHeader
          count={filtered.length}
          noun={['well', 'wells']}
          sticky={false}
          aside={
            <span className="flex items-center gap-2">
              {formatValue(horizontal, 0)} horizontal
              <Button variant="ghost" size="sm" onClick={exportCsv} disabled={!filtered.length}>
                <Download className="size-3.5" aria-hidden="true" />
                CSV
              </Button>
            </span>
          }
        />
        <div aria-label="Well list">
          {loading ? (
            <ListState loading />
          ) : !error && !filtered.length ? (
            <ListState empty emptyLabel="No wells match these filters." />
          ) : (
            pageRows.map((well) => (
              <ResultRow
                key={well.waNum}
                title={wellTitle(well)}
                subtitle={`WA ${well.waNum} · ${cleanText(well.operator) || 'Unknown operator'}`}
                meta={`${cleanText(well.areaDesc) || '—'} / ${cleanText(well.formDesc) || '—'} · ${orientationLabel(well.orientation)}`}
                trailing={<span className="text-xs tabular-nums">{formatValue(well.gasProd3Yr, 0)}</span>}
                selected={well.waNum === selectedWa}
                onClick={() => nav.well(well.waNum)}
              />
            ))
          )}
        </div>
        {filtered.length > PAGE_SIZE && (
          <PaginationControls page={shownPage} pageCount={pageCount} onPageChange={setPage} label="Well list pages" />
        )}
        <p className="text-xs text-muted-foreground">
          Trailing figure: 3-year gas, 000 m³. {wells.length - wells.filter(hasLocation).length} wells without surface
          coordinates are listed but not mapped.
        </p>
      </section>

      {selectedWa != null ? (
        <WellDetail
          key={selectedWa}
          waNum={selectedWa}
          wells={wells}
          unit={unit}
          onUnitChange={onUnitChange}
          nav={nav}
          dataCurrentTo={dataCurrentTo}
        />
      ) : (
        <section className="rounded-xl border bg-card p-6">
          <h2 className="text-base font-semibold">Pick a well</h2>
          <EmptyHint>
            Click a point on the map, a row in the list or the table to see its production, completions, gas analysis,
            drilling, casing, pay zone and abandonment records, with peer comparison and decline.
          </EmptyHint>
        </section>
      )}
    </div>
  )
}

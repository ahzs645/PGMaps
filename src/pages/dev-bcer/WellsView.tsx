import { useLayoutEffect, useMemo, useState } from 'react'
import { Download, Flame, RotateCcw, SlidersHorizontal, X } from 'lucide-react'
import { csvRows } from '@pgmaps/geo-toolkit/export'
import { resizeMap } from '@pgmaps/geo-toolkit/map/map-resize'
import { useFlyToSelection } from '@/components/ui/map-fly-to'
import { Button } from '@/components/ui/button'
import { Map, MapClusterLayer, MapControls, MapMarker, MapScaleBar, MarkerContent, useMap } from '@/components/ui/map'
import { MapHeatmapLayer } from '@/components/ui/map-layers'
import { InlineAlert, LegendItem, SearchInput, ToggleChip } from '@/components/ui/map-panels'
import { SegmentedControl } from '@/components/ui/segmented-control'
import { AppSelect } from '@/components/ui/select'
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

const BC_NORTHEAST: [number, number] = [-121.9, 57.3]

const ORIENTATION_OPTIONS = [
  { value: 'all', label: 'All' },
  { value: 'horizontal', label: 'Horizontal' },
  { value: 'vertical', label: 'Vertical' },
] as const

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
  const [moreOpen, setMoreOpen] = useState(false)
  const [colorMode, setColorMode] = useState<ColorMode>('orientation')
  const [showHeatmap, setShowHeatmap] = useState(false)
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

  return (
    <div
      className={cn(
        'grid grid-cols-1 items-start gap-3 p-3',
        selectedWa != null && 'lg:grid-cols-[clamp(450px,36vw,540px)_minmax(0,1fr)]',
      )}
    >
      <section
        aria-label="Well browser"
        className="min-w-0 space-y-3 rounded-xl border bg-card p-3 [container-type:inline-size]"
      >
        <div className="flex flex-wrap items-center justify-between gap-2" aria-live="polite">
          <h2 className="flex items-center gap-2 text-base font-semibold">
            <Flame className="size-4 text-orange-600" aria-hidden="true" />
            {formatValue(filtered.length, 0)} {filtered.length === 1 ? 'well' : 'wells'}
          </h2>
          <span className="flex items-center gap-2 text-xs text-muted-foreground">
            {formatValue(horizontal, 0)} horizontal
            <Button variant="ghost" size="sm" onClick={exportCsv} disabled={!filtered.length}>
              <Download className="size-3.5" aria-hidden="true" />
              CSV
            </Button>
          </span>
        </div>

        <div className="relative h-[clamp(14rem,32dvh,24rem)] overflow-hidden rounded-lg border">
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
            {selected && hasLocation(selected) && <SelectedWellMarker well={selected} />}
          </Map>
        </div>

        <div className="flex flex-wrap items-center gap-2">
          <label className="flex min-w-0 max-w-sm flex-1 items-center gap-2 text-xs font-medium">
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
          <div
            role="group"
            aria-label="Map legend"
            className="flex flex-wrap gap-x-3 gap-y-1 text-xs text-muted-foreground [@container(max-width:44rem)]:w-full"
          >
            {coloring.classes.map((item) => (
              <LegendItem key={item.label} color={item.color} label={item.label} />
            ))}
            {selected && hasLocation(selected) && <LegendItem color="#e11d48" label="Selected well" />}
          </div>
        </div>

        <div className="grid grid-cols-2 items-end gap-2 [@container(min-width:40rem)]:grid-cols-4 [@container(min-width:65rem)]:grid-cols-[2fr_repeat(4,minmax(0,1fr))]">
          <label className="col-span-full min-w-0 text-xs font-medium [@container(min-width:65rem)]:col-span-1">
            Search wells
            <SearchInput
              value={filters.text}
              onChange={(event) => set('text', event.target.value)}
              placeholder="Well name or WA number (% or * as wildcards)"
              aria-label="Search wells by name or WA number"
              className="mt-1 h-8 rounded-md py-1 font-normal md:text-xs"
            />
          </label>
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
        {moreOpen && (
          <div className="grid grid-cols-2 gap-2 rounded-lg border bg-background p-2.5 [@container(min-width:48rem)]:grid-cols-5">
            {textField('WA from', filters.waFrom, (value) => set('waFrom', value))}
            {textField('WA to', filters.waTo, (value) => set('waTo', value))}
            <div className="col-span-2 [@container(min-width:48rem)]:col-span-1">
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
        <WellTable
          label="Oil and gas wells"
          fileName="bcer-wells"
          wells={filtered}
          nav={nav}
          selectedWa={selectedWa}
          loading={loading}
          error={error}
          linkRows
          toolbarFilters={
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
              <Button
                variant="ghost"
                size="sm"
                title={moreOpen ? 'Fewer filters' : 'More filters'}
                aria-expanded={moreOpen}
                onClick={() => setMoreOpen((open) => !open)}
              >
                <SlidersHorizontal className="size-3.5" aria-hidden="true" />
                <span className="[@container(max-width:18rem)]:sr-only sm:[@container(max-width:32rem)]:sr-only">
                  {moreOpen ? 'Fewer filters' : 'More filters'}
                </span>
              </Button>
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
          }
        />
        {unmapped > 0 && (
          <p className="text-xs text-muted-foreground">
            {formatValue(unmapped, 0)} {unmapped === 1 ? 'well appears' : 'wells appear'} only in the table because
            surface coordinates are missing.
          </p>
        )}
      </section>

      {selectedWa != null && (
        <div className="min-w-0 space-y-2">
          <Button variant="ghost" size="sm" className="ml-auto flex" onClick={() => nav.well(null)}>
            <X aria-hidden="true" />
            Close details
          </Button>
          <WellDetail
            key={selectedWa}
            waNum={selectedWa}
            wells={wells}
            unit={unit}
            onUnitChange={onUnitChange}
            nav={nav}
            dataCurrentTo={dataCurrentTo}
          />
        </div>
      )}
    </div>
  )
}

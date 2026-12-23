import { ResponsiveToolbar } from '@/components/ui/responsive-toolbar'
import { FormField as Field, StyledSelect } from '@/components/ui/form-field'
import { useMemo, useState, type ReactNode } from 'react'
import { useSearchParams } from 'react-router-dom'
import { Check, Download, Droplets, Info, Library, CloudSun, Waves, PanelLeftClose, PanelLeftOpen } from 'lucide-react'
import { RangeControls, SelectedSeriesList, SeriesLegend } from '@pgmaps/geo-toolkit/ui'
import { dateColumn, numberColumn, textColumn } from '@/components/map/tableColumns'
import { defineTableSource, MapTableBridge, useMapTable, useMapTableState } from '@/components/map/useMapTable'
import { Button } from '@/components/ui/button'
import { DialogShell } from '@/components/ui/dialog-shell'
import { Map, MapControls, MapMarker, MapScaleBar, MarkerContent, MarkerTooltip } from '@/components/ui/map'
import { InlineAlert, SearchInput, SidebarSection } from '@/components/ui/map-panels'
import { ListHeader, ListState, ResultRow } from '@/components/ui/result-list'
import { SegmentedControl } from '@/components/ui/segmented-control'
import { FullscreenButton, useElementFullscreen } from '@/components/ui/fullscreen-panel'
import {
  DashboardActions,
  DashboardLayoutPicker,
  DashboardPanel,
  DashboardRow,
  DashboardWorkspace,
  TabbedDashboard,
  useDashboardFrame,
  useDashboardLayout,
} from '@/components/ui/dashboard-workspace'
import { TilePane } from '@/components/ui/tiled-workspace'
import { downloadText } from '@/lib/download'
import { useSetUrlParams } from '@/hooks/useUrlState'
import { AirWaterChart, ChartArea, SeasonChart, TimeChart } from './dev-water-temperature/Charts'
import {
  filterRange,
  MONTHS,
  observationsCsv,
  SERIES_COLORS,
  timeRows,
  trailingMonthRange,
  type Aggregation,
  type DateRange,
  type Station,
} from './dev-water-temperature/data'
import { useWaterTemperature } from './dev-water-temperature/useWaterTemperature'
import { chartDownloads } from './dev-water-temperature/exportChart'
import { FitStations } from './dev-water-temperature/FitStations'
import { NechakoOutline, useNechakoBoundary } from './dev-water-temperature/NechakoScope'
import { MapTableSwitch } from '@/components/map/MapTableSwitch'
import { UNBC, waterDownload, waterSourceLabel, WATER_ARCHIVE_URL } from './dev-water-temperature/source'
import { WeatherStations } from './dev-water-temperature/WeatherStations'
import { TabBar } from '@/components/ui/tab-bar'
import { Streamflow } from './dev-water-temperature/Streamflow'
import { barSelectClass, WATER_COLUMNS, WATER_DASHBOARD, type WaterPane } from './dev-water-temperature/workspace'

const fieldClass =
  'min-w-0 w-full rounded-md border border-input bg-background px-2 py-2 text-base text-foreground md:text-sm'

const STATION_COLOR = '#1b9e77'
/** The range fields, presets and actions on one line of the header, with the actions as icons. */
const CONTROLS_WIDTH = 720
/** The map is shorter than a full map page, so the table opens lower than the default pane. */
const TABLE_PANE_HEIGHT = 220
const STATION_COLUMNS = [
  textColumn<Station>('code', 'Station', (station) => station.station_code),
  textColumn<Station>('waterbody', 'Waterbody', (station) => station.waterbody_name),
  textColumn<Station>('description', 'Description', (station) => station.station_description),
  textColumn<Station>('provider', 'Provider', (station) => station.provider_name),
  dateColumn<Station>('start', 'First day', (station) => station.start),
  dateColumn<Station>('end', 'Last day', (station) => station.end),
  numberColumn<Station>('days', 'Days', (station) => station.n),
]

const views = [
  { value: 'water', label: 'Water stations', icon: Droplets },
  { value: 'weather', label: 'Weather stations', icon: CloudSun },
  { value: 'flow', label: 'Streamflow', icon: Waves },
] as const

export default function DevWaterTemperature() {
  const [params] = useSearchParams()
  const setParams = useSetUrlParams()
  const view = views.find((item) => item.value === params.get('view'))?.value ?? 'water'
  const data = useWaterTemperature()
  const boundary = useNechakoBoundary()

  const panel = (value: (typeof views)[number]['value']) => ({
    id: `water-explorer-panel-${value}`,
    'aria-labelledby': `water-explorer-tab-${value}`,
    hidden: view !== value,
  })

  return (
    <TabbedDashboard
      title="Nechako water temperature"
      tabs={
        <TabBar
          value={view}
          options={views}
          onChange={(next) => setParams({ view: next === 'water' ? null : next })}
          label="Water and weather explorer"
          idPrefix="water-explorer"
          variant="underline"
          className="min-w-0 max-w-full border-b-0"
        />
      }
    >
      {/* The water stations stay mounted, so the map, selection and zooms are as they were left. */}
      <DashboardPanel {...panel('water')}>
        <WaterStations data={data} boundary={boundary} active={view === 'water'} />
      </DashboardPanel>
      <DashboardPanel {...panel('weather')}>
        {view === 'weather' && <WeatherStations boundary={boundary} />}
      </DashboardPanel>
      <DashboardPanel {...panel('flow')}>
        {view === 'flow' && (
          <Streamflow stations={data.stations} catalogError={data.catalogError} retryCatalog={data.retry} />
        )}
      </DashboardPanel>
    </TabbedDashboard>
  )
}

function WaterStations({
  data,
  boundary,
  active,
}: {
  data: ReturnType<typeof useWaterTemperature>
  boundary: ReturnType<typeof useNechakoBoundary>
  /** This tab is the one on screen, so its controls go in the header. */
  active: boolean
}) {
  const layout = useDashboardLayout(WATER_DASHBOARD)
  const collapsed = layout.hidden.includes('stations')
  const frame = useDashboardFrame()
  const { ref: mapRef, fullscreen: mapFullscreen, toggle: toggleMapFullscreen } = useElementFullscreen<HTMLDivElement>()
  const [browserOpen, setBrowserOpen] = useState(false)
  const [hiddenIds, setHiddenIds] = useState<Set<string>>(() => new Set())
  const [search, setSearch] = useState('')
  const [minimumDays, setMinimumDays] = useState('')
  const [coversFrom, setCoversFrom] = useState('')
  const [coversTo, setCoversTo] = useState('')
  const [selectedOnly, setSelectedOnly] = useState(false)
  const [sort, setSort] = useState('code')
  const [aggregation, setAggregation] = useState<Aggregation>('day')
  const [startMonth, setStartMonth] = useState(6)
  const [endMonth, setEndMonth] = useState(8)
  const [range, setRange] = useState<DateRange>(null)
  const [individual, setIndividual] = useState(false)
  const [minimumAir, setMinimumAir] = useState(-10)
  const selectedIds = useMemo(() => new Set(data.selection.items.map((item) => item.id)), [data.selection.items])
  const selectedStations = data.selection.items.flatMap((item) => {
    const station = data.stations.find((station) => station.station_id === item.id)
    return station ? [{ station, color: SERIES_COLORS[item.slot] }] : []
  })
  const scopedStations = data.stations
  const filtered = useMemo(
    () =>
      scopedStations
        .filter(
          (station) =>
            (!search ||
              `${station.station_code} ${station.waterbody_name} ${station.station_description} ${station.provider_name}`
                .toLowerCase()
                .includes(search.toLowerCase())) &&
            (!minimumDays || station.n >= Number(minimumDays)) &&
            (!coversFrom || station.start <= coversFrom) &&
            (!coversTo || station.end >= coversTo) &&
            (!selectedOnly || selectedIds.has(station.station_id)),
        )
        .sort((a, b) =>
          sort === 'count'
            ? b.n - a.n
            : sort === 'waterbody'
              ? (a.waterbody_name ?? '').localeCompare(b.waterbody_name ?? '')
              : a.station_code.localeCompare(b.station_code),
        ),
    [scopedStations, search, minimumDays, coversFrom, coversTo, selectedOnly, selectedIds, sort],
  )
  const tableState = useMapTableState({ initialHeight: TABLE_PANE_HEIGHT })
  const tableSources = useMemo(
    () => [
      defineTableSource<Station>({
        id: 'stations',
        label: 'Stations',
        color: STATION_COLOR,
        shape: 'point',
        rows: filtered,
        columns: STATION_COLUMNS,
        getRowId: (station) => station.station_id,
        getRowCenter: (station) => [station.longitude, station.latitude],
        flyZoom: 10,
        exportFileName: 'water-temperature-stations',
      }),
    ],
    [filtered],
  )
  const table = useMapTable({
    sources: tableSources,
    state: tableState,
    selectedRowId: data.selection.items.at(-1)?.id ?? null,
    onSelectRow: (station: Station) => data.toggle(station.station_id),
    fill: true,
  })
  const visibleSeries = useMemo(
    () => data.series.filter((item) => !hiddenIds.has(item.station.station_id)),
    [data.series, hiddenIds],
  )
  const rows = useMemo(
    () => timeRows(visibleSeries, aggregation, startMonth, endMonth),
    [visibleSeries, aggregation, startMonth, endMonth],
  )
  const filteredSeries = useMemo(
    () => visibleSeries.map((item) => ({ ...item, data: filterRange(item.data, range) })),
    [visibleSeries, range],
  )
  const dailyCount = filteredSeries.reduce(
    (sum, item) => sum + item.data.filter((point) => point.temp_c !== null).length,
    0,
  )
  const pairedCount = filteredSeries.reduce(
    (sum, item) =>
      sum +
      item.data.filter((point) => point.temp_c !== null && point.airtemp_c !== null && point.airtemp_c >= minimumAir)
        .length,
    0,
  )
  const allDates = data.series.flatMap((item) => item.data.map((point) => point.date)).sort()
  const extent: DateRange = allDates.length ? [allDates[0], allDates[allDates.length - 1]] : null
  const exportSeries = visibleSeries.map((item) => ({
    id: item.station.station_id,
    label: `${item.station.station_code}: ${item.station.waterbody_name ?? ''}`,
    color: item.color,
  }))
  const exportDates = (range ?? extent)?.join(' – ') ?? 'No observations'
  const activeRange = range ?? extent
  const sourceDate = data.config.updated?.slice(0, 10)
  const sourceDetails = `${waterSourceLabel}${sourceDate ? ` · updated ${sourceDate}` : ' · update date unavailable'}. Air values are supplied with the water series and have no per-reading source label.`

  const changeRange = (next: DateRange) => {
    if (!next || next[0] <= next[1]) setRange(next)
  }
  const resetFilters = () => {
    setSearch('')
    setMinimumDays('')
    setCoversFrom('')
    setCoversTo('')
    setSelectedOnly(false)
  }
  const exportCsv = () =>
    downloadText(
      observationsCsv(data.series, range, data.config.updated),
      'unbc-water-temperature.csv',
      'text/csv;charset=utf-8',
    )

  const toggleSeries = (id: string) =>
    setHiddenIds((previous) => {
      const next = new Set(previous)
      if (next.has(id)) next.delete(id)
      else next.add(id)
      return next
    })

  const seriesItems = selectedStations.map(({ station, color }) => ({
    id: station.station_id,
    label: station.station_code,
    detail: station.waterbody_name,
    color,
    visible: !hiddenIds.has(station.station_id),
  }))
  const renderSeriesLegend = (compact = false) => (
    <SeriesLegend items={seriesItems} onToggle={toggleSeries} compact={compact} label="Station series" />
  )
  const seriesLegend = renderSeriesLegend()
  const rangeControls = (
    <RangeControls
      testId="range-toolbar"
      presetLabel="Time zoom presets"
      disabled={!extent}
      start={{
        label: 'Plot range starts',
        type: 'date',
        value: activeRange?.[0] ?? '',
        min: extent?.[0],
        max: activeRange?.[1],
      }}
      end={{
        label: 'Plot range ends',
        type: 'date',
        value: activeRange?.[1] ?? '',
        min: activeRange?.[0],
        max: extent?.[1],
      }}
      onChange={(field, value) => {
        if (value && activeRange) changeRange(field === 'start' ? [value, activeRange[1]] : [activeRange[0], value])
      }}
      presets={[
        { id: '1', label: '1m' },
        { id: '3', label: '3m' },
        { id: '6', label: '6m' },
        { id: '12', label: '1y', accessibleLabel: 'Last year', title: 'Last 12 months' },
      ]}
      onPreset={(id) => changeRange(trailingMonthRange(extent, Number(id)))}
      reset={{ label: 'All', accessibleLabel: 'All dates', disabled: !range, onClick: () => setRange(null) }}
    />
  )

  const seasonMonth = (label: string, month: number, setMonth: (month: number) => void) => (
    <StyledSelect
      aria-label={label}
      className={barSelectClass('w-24')}
      value={month}
      onChange={(event) => {
        setMonth(Number(event.target.value))
        setRange(null)
      }}
    >
      {MONTHS.map((name, index) => (
        <option key={name} value={index + 1}>
          {name}
        </option>
      ))}
    </StyledSelect>
  )

  const contents: Partial<Record<WaterPane, ReactNode>> = {
    stations: (
      <TilePane
        title="Station browser"
        heading={<span className="truncate text-sm font-semibold">Stations</span>}
        actions={<MapTableSwitch table={table} label="Show stations as" />}
      >
        {() => (
          <div id="water-station-browser" className="flex min-h-0 flex-1 flex-col gap-2">
            <div
              ref={mapRef}
              hidden={Boolean(table.activeSource)}
              data-fullscreen={mapFullscreen || undefined}
              className="relative min-h-[180px] flex-1 basis-0 overflow-hidden rounded-lg border bg-background [&[data-fullscreen]]:fixed [&[data-fullscreen]]:inset-0 [&[data-fullscreen]]:z-[1401] [&[data-fullscreen]]:h-dvh [&[data-fullscreen]]:rounded-none"
              data-testid="station-map"
            >
              <Map
                center={[-124.5, 54.2]}
                zoom={7}
                controls={
                  <MapControls position="top-right" showZoom showCompass={false}>
                    <FitStations stations={scopedStations} />
                  </MapControls>
                }
                deferResize={table.deferResize}
              >
                <MapTableBridge table={table} />
                <NechakoOutline boundary={boundary.boundary} />
                <MapScaleBar position="bottom-left" />
                {[...filtered]
                  .sort((a, b) => Number(selectedIds.has(a.station_id)) - Number(selectedIds.has(b.station_id)))
                  .map((station) => {
                    const selected = data.selection.items.find((item) => item.id === station.station_id)
                    const color = selected ? SERIES_COLORS[selected.slot] : selectedIds.size ? '#808080' : STATION_COLOR
                    return (
                      <MapMarker
                        key={station.station_id}
                        longitude={station.longitude}
                        latitude={station.latitude}
                        anchor="center"
                      >
                        <MarkerContent style={{ zIndex: selected ? 10 : 0 }}>
                          <button
                            type="button"
                            aria-label={`Map station ${station.station_code}`}
                            aria-pressed={Boolean(selected)}
                            onClick={() => data.toggle(station.station_id)}
                            className="flex items-center justify-center rounded-full focus-visible:outline focus-visible:outline-2 focus-visible:outline-ring"
                            style={{
                              width: selected ? 25 : 18,
                              height: selected ? 25 : 18,
                            }}
                          >
                            <svg
                              width="100%"
                              height="100%"
                              viewBox={selected ? '0 0 25 25' : '0 0 18 18'}
                              aria-hidden="true"
                            >
                              <circle
                                cx={selected ? 12.5 : 9}
                                cy={selected ? 12.5 : 9}
                                r={selected ? 10 : 8}
                                stroke={color}
                                strokeWidth={selected ? 5 : 2}
                                strokeOpacity={selected || !selectedIds.size ? 1 : 0.5}
                                fill={color}
                                fillOpacity={selected ? 0.2 : 0.25}
                              />
                            </svg>
                          </button>
                        </MarkerContent>
                        <MarkerTooltip>
                          <span className="font-medium">{station.station_code}</span>
                          <br />
                          {station.waterbody_name}
                          <br />
                          {station.provider_name}
                          <br />
                          {station.start} – {station.end} · {station.n.toLocaleString('en-CA')} days
                        </MarkerTooltip>
                      </MapMarker>
                    )
                  })}
              </Map>
              {!selectedIds.size && (
                <div className="pointer-events-none absolute bottom-12 left-2 flex items-center gap-2 rounded-md bg-background/90 px-2 py-1 text-xs">
                  <svg width="18" height="18" aria-hidden="true">
                    <circle
                      cx="9"
                      cy="9"
                      r="8"
                      stroke={STATION_COLOR}
                      strokeWidth="2"
                      fill={STATION_COLOR}
                      fillOpacity="0.25"
                    />
                  </svg>
                  UNBC
                </div>
              )}
              <div className="absolute bottom-8 right-2 rounded-md border bg-background">
                <FullscreenButton title="Station map" fullscreen={mapFullscreen} onClick={toggleMapFullscreen} />
              </div>
            </div>

            {table.activeSource && (
              <div className="min-h-[180px] flex-1 basis-0 overflow-hidden rounded-lg border">
                {table.layout.bottomPane}
              </div>
            )}
            <DialogShell
              title="Find stations"
              open={browserOpen}
              onOpenChange={setBrowserOpen}
              closeLabel="Close station browser"
              portalContainer={frame}
              size="md"
              trigger={
                <Button variant="outline" size="sm" className="w-full shrink-0">
                  Browse stations
                </Button>
              }
              bodyClassName="p-0 workspace-sm:p-0"
              footer={
                data.selection.notice ? <InlineAlert tone="warning">{data.selection.notice}</InlineAlert> : undefined
              }
            >
              <SidebarSection
                actions={
                  <Button size="sm" variant="ghost" onClick={resetFilters}>
                    Reset filters
                  </Button>
                }
              >
                <div className="space-y-3">
                  <SearchInput
                    icon
                    aria-label="Search stations"
                    placeholder="Station, waterbody or provider…"
                    value={search}
                    onChange={(event) => setSearch(event.target.value)}
                    onClear={() => setSearch('')}
                  />
                  <div className="grid grid-cols-2 gap-3">
                    <Field label="Starts on or before">
                      <input
                        className={fieldClass}
                        type="date"
                        value={coversFrom}
                        onChange={(event) => setCoversFrom(event.target.value)}
                      />
                    </Field>
                    <Field label="Ends on or after">
                      <input
                        className={fieldClass}
                        type="date"
                        value={coversTo}
                        onChange={(event) => setCoversTo(event.target.value)}
                      />
                    </Field>
                    <Field label="Minimum observed days">
                      <input
                        className={fieldClass}
                        type="number"
                        min={0}
                        value={minimumDays}
                        onChange={(event) => setMinimumDays(event.target.value)}
                      />
                    </Field>
                    <Field label="Sort stations">
                      <StyledSelect
                        className={fieldClass}
                        value={sort}
                        onChange={(event) => setSort(event.target.value)}
                      >
                        <option value="code">Station code</option>
                        <option value="count">Most observations</option>
                        <option value="waterbody">Waterbody</option>
                      </StyledSelect>
                    </Field>
                  </div>
                  <label className="flex min-w-0 items-center gap-2 text-sm">
                    <input
                      type="checkbox"
                      checked={selectedOnly}
                      onChange={(event) => setSelectedOnly(event.target.checked)}
                    />
                    Selected stations only
                  </label>
                </div>
              </SidebarSection>
              <ListHeader count={filtered.length} noun={['station', 'stations']} sticky={false} />
              <div aria-label="Station list">
                {data.catalogLoading ? (
                  <ListState loading />
                ) : !filtered.length ? (
                  <ListState empty emptyLabel="No stations match these filters." />
                ) : (
                  filtered.map((station) => (
                    <ResultRow
                      key={station.station_id}
                      aria-label={`Select station ${station.station_code}`}
                      title={station.station_code}
                      subtitle={station.waterbody_name}
                      meta={`${station.start} – ${station.end} · ${station.n.toLocaleString('en-CA')} days`}
                      selected={selectedIds.has(station.station_id)}
                      leading={
                        selectedIds.has(station.station_id) ? (
                          <Check className="size-4" />
                        ) : (
                          <Droplets className="size-4 text-muted-foreground" />
                        )
                      }
                      onClick={() => data.toggle(station.station_id)}
                    />
                  ))
                )}
              </div>
            </DialogShell>

            <SidebarSection
              title={`Selected (${selectedIds.size}/4)`}
              // The map gives way first; with the daily details open, this list scrolls.
              className="min-h-0 overflow-y-auto border-b-0 bg-transparent p-0 pt-1"
              actions={
                <Button
                  variant="ghost"
                  size="sm"
                  onClick={() => {
                    data.clear()
                    setRange(null)
                  }}
                  disabled={!selectedIds.size}
                >
                  Clear
                </Button>
              }
            >
              <div aria-live="polite" className="space-y-2">
                <SelectedSeriesList
                  items={seriesItems}
                  onToggle={toggleSeries}
                  onRemove={data.toggle}
                  testId="selected-stations"
                  empty="Choose a station to load its observations."
                />
                {selectedStations.length > 0 && (
                  <details className="text-xs text-muted-foreground">
                    <summary className="cursor-pointer">Daily details and source files</summary>
                    <div className="mt-1 space-y-2">
                      {selectedStations.map(({ station }) => {
                        const observations = data.series.find(
                          (item) => item.station.station_id === station.station_id,
                        )?.data
                        const day =
                          observations &&
                          filterRange(observations, range)
                            .filter((item) => item.temp_c !== null)
                            .at(-1)
                        return (
                          <div key={station.station_id}>
                            <p>
                              <span className="font-medium text-foreground">{station.station_code}</span>
                              {day && (
                                <span>
                                  {' '}
                                  · {day.date}
                                  {day.min_temp_c != null &&
                                    day.max_temp_c != null &&
                                    ` · ${day.min_temp_c} to ${day.max_temp_c} °C`}
                                  {day.n_values != null && ` · ${day.n_values} readings`}
                                </span>
                              )}
                            </p>
                            <div className="flex flex-wrap gap-x-2">
                              {station.csv_filename && (
                                <a className="underline" href={waterDownload('csv', station.csv_filename)}>
                                  15-minute water
                                </a>
                              )}
                              {station.airtemp_csv_filename && (
                                <a className="underline" href={waterDownload('airtemp', station.airtemp_csv_filename)}>
                                  Hourly air
                                </a>
                              )}
                            </div>
                          </div>
                        )
                      })}
                      <a className="underline" href={WATER_ARCHIVE_URL} target="_blank" rel="noreferrer">
                        Citable water archive
                      </a>
                    </div>
                  </details>
                )}
                {!browserOpen && data.selection.notice && (
                  <InlineAlert tone="warning">{data.selection.notice}</InlineAlert>
                )}
                {data.loading && <InlineAlert loading>Loading station observations…</InlineAlert>}
                {data.selection.items
                  .filter((item) => data.errors[item.id])
                  .map((item) => (
                    <InlineAlert key={item.id} tone="error">
                      {item.id}: {data.errors[item.id]}
                      <Button variant="outline" size="sm" className="mt-2" onClick={data.retry}>
                        Retry observations
                      </Button>
                    </InlineAlert>
                  ))}
              </div>
            </SidebarSection>
          </div>
        )}
      </TilePane>
    ),
    time: (
      <TilePane
        title="Water temperature over time"
        loading={data.loading}
        menuActions={chartDownloads(
          'Water temperature over time',
          `${aggregation === 'day' ? 'Daily' : aggregation === 'month' ? 'Monthly mean' : `Seasonal mean (${MONTHS[startMonth - 1]}–${MONTHS[endMonth - 1]})`} · ${exportDates}`,
          exportSeries,
        )}
        help="Drag across the timeline or move the navigator handles to filter all three plots. Use All dates to reset. Monthly and seasonal means require 75% of calendar days. Downloads include the displayed range, units and station colors."
        actions={
          <div className="flex flex-wrap items-center gap-2">
            <SegmentedControl
              label="Time aggregation"
              value={aggregation}
              onChange={(value) => {
                setAggregation(value)
                setRange(null)
              }}
              fullWidth={false}
              size="sm"
              options={[
                { value: 'day', label: 'Daily' },
                {
                  value: 'month',
                  label: 'Monthly',
                  title: 'Monthly means require at least 75% of calendar days. Missing values remain gaps.',
                },
                {
                  value: 'season',
                  label: 'Seasonal',
                  title: 'Seasonal means require at least 75% of calendar days. Missing values remain gaps.',
                },
              ]}
            />
          </div>
        }
      >
        {(fullscreen) => (
          <>
            {fullscreen && (
              <div className="mb-2 flex flex-wrap gap-2">
                {[1, 3, 6, 12].map((months) => (
                  <Button
                    key={months}
                    variant="outline"
                    size="sm"
                    disabled={!extent}
                    onClick={() => changeRange(trailingMonthRange(extent, months))}
                  >
                    {months === 12 ? '1y' : `${months}m`}
                  </Button>
                ))}
                <Button variant="ghost" size="sm" onClick={() => setRange(null)}>
                  All dates
                </Button>
              </div>
            )}
            {aggregation === 'season' && (
              <div className="mb-2 flex shrink-0 items-center gap-2 text-xs text-muted-foreground">
                <span aria-hidden="true">Season</span>
                {seasonMonth('Season starts', startMonth, setStartMonth)}
                <span aria-hidden="true">to</span>
                {seasonMonth('Season ends', endMonth, setEndMonth)}
              </div>
            )}
            {fullscreen && seriesLegend}
            <ChartArea>
              {(height) => (
                <TimeChart
                  height={height}
                  rows={rows}
                  series={visibleSeries}
                  range={range}
                  onRange={changeRange}
                  aggregation={aggregation}
                  startMonth={startMonth}
                  endMonth={endMonth}
                />
              )}
            </ChartArea>
          </>
        )}
      </TilePane>
    ),
    waterRow: (
      <DashboardRow
        id="water-row"
        layout={layout}
        panes={[
          {
            id: 'season',
            label: 'seasonality',
            size: 1.04,
            min: 240,
            stackedHeight: 380,
            content: (
              <TilePane
                title="Seasonality"
                loading={data.loading}
                menuActions={chartDownloads(
                  'Seasonality',
                  `${individual ? 'Individual years' : 'Mean & observed range'} · ${exportDates}`,
                  exportSeries,
                )}
                help="Mean & range shows the daily mean and observed minimum–maximum across years. Years shows one line per station and year; hover a line to highlight it. Drag a rectangle to zoom both axes; Reset zoom or Home restores the view."
                actions={
                  <div className="flex flex-wrap items-center gap-2">
                    <SegmentedControl
                      label="Seasonality display"
                      value={individual ? 'years' : 'mean'}
                      onChange={(value) => setIndividual(value === 'years')}
                      fullWidth={false}
                      size="sm"
                      options={[
                        {
                          value: 'mean',
                          label: 'Mean & range',
                          title: 'Daily mean and observed minimum–maximum across years; not a confidence interval.',
                        },
                        {
                          value: 'years',
                          label: 'Years',
                          title: 'One line per station and year, aligned by calendar date.',
                        },
                      ]}
                    />
                  </div>
                }
              >
                {(fullscreen) => (
                  <>
                    {fullscreen && seriesLegend}
                    <ChartArea>
                      {(height) => (
                        <SeasonChart
                          height={height}
                          series={filteredSeries}
                          individual={individual}
                          dates={exportDates}
                        />
                      )}
                    </ChartArea>
                  </>
                )}
              </TilePane>
            ),
          },
          {
            id: 'air',
            label: 'air vs. water',
            min: 240,
            stackedHeight: 380,
            content: (
              <TilePane
                title="Air vs. water"
                loading={data.loading}
                menuActions={chartDownloads(
                  'Air vs. water',
                  `Minimum air ${minimumAir} °C · ${exportDates}`,
                  exportSeries,
                )}
                help="Each point pairs daily water temperature with the air value supplied in the same UNBC file. The file has no per-reading air source label. The dashed line marks equal temperatures. Drag to zoom and use Reset zoom or Home to restore the view."
                actions={
                  <div className="flex flex-wrap items-center gap-2">
                    <label className="flex items-center gap-2 text-xs text-muted-foreground">
                      Min. air °C
                      <input
                        aria-label="Minimum air temperature (°C)"
                        className="h-7 w-16 rounded border bg-background px-2 text-sm text-foreground"
                        type="number"
                        value={minimumAir}
                        onChange={(event) => setMinimumAir(Number(event.target.value))}
                      />
                    </label>
                  </div>
                }
              >
                {(fullscreen) => (
                  <>
                    <span className="sr-only" data-testid="paired-count">
                      {pairedCount.toLocaleString('en-CA')} paired days
                    </span>
                    {fullscreen && seriesLegend}
                    <ChartArea>
                      {(height) => <AirWaterChart height={height} series={filteredSeries} minimum={minimumAir} />}
                    </ChartArea>
                  </>
                )}
              </TilePane>
            ),
          },
        ]}
      />
    ),
  }

  return (
    <>
      {active && (
        <DashboardActions width={CONTROLS_WIDTH + (collapsed ? selectedStations.length * 32 : 0)}>
          <div
            role="group"
            aria-label="Page controls"
            className="flex min-w-0 flex-1 flex-wrap items-center justify-end gap-2"
          >
            {rangeControls}
            {collapsed && renderSeriesLegend(true)}
            <div className="flex min-w-0 flex-1 basis-40 items-center gap-1">
              <a
                href={UNBC}
                target="_blank"
                rel="noreferrer"
                title={sourceDetails}
                aria-label={sourceDetails}
                className="inline-flex size-8 shrink-0 touch:size-11 items-center justify-center text-muted-foreground"
              >
                <Info className="size-4" aria-hidden="true" />
              </a>
              <ResponsiveToolbar
                size="field"
                tight
                label="Temperature actions"
                moreLabel="More dashboard actions"
                className="min-w-0 flex-1 justify-end"
                actions={[
                  {
                    id: 'stations',
                    label: collapsed ? 'Show stations' : 'Hide stations',
                    icon: collapsed ? PanelLeftOpen : PanelLeftClose,
                    expanded: !collapsed,
                    controls: 'water-station-browser',
                    iconOrder: 2,
                    onSelect: () => layout.toggle('stations'),
                  },
                  { id: 'library', label: 'Dev library', icon: Library, iconOnly: true, menuOrder: 3, to: '/dev' },
                  {
                    id: 'csv',
                    label: 'CSV',
                    ariaLabel: 'Download daily CSV',
                    title: 'Download daily CSV',
                    icon: Download,
                    iconOrder: 1,
                    menuOrder: 4,
                    onSelect: exportCsv,
                    disabled: !data.series.length || data.loading,
                  },
                ]}
              />
            </div>
          </div>
          <DashboardLayoutPicker config={WATER_DASHBOARD} layout={layout} label="Water dashboard layout" />
        </DashboardActions>
      )}
      <p className="sr-only" role="status" data-testid="range-summary">
        {dailyCount.toLocaleString('en-CA')} water observations
        {activeRange ? ` · ${activeRange[0]} – ${activeRange[1]}` : ''}
      </p>
      {selectedStations.length > 0 && !visibleSeries.length && !data.loading && (
        <p className="text-xs text-muted-foreground">
          All station series are hidden. Use the station colors to show them.
        </p>
      )}
      {data.catalogError && (
        <InlineAlert tone="error" title="Station catalog unavailable">
          {data.catalogError}
          <Button variant="outline" size="sm" className="ml-3" onClick={data.retry}>
            Retry loading
          </Button>
        </InlineAlert>
      )}

      <DashboardWorkspace
        columns={WATER_COLUMNS}
        contents={contents}
        layout={layout}
        alsoHidden={layout.hidden.includes('season') && layout.hidden.includes('air') ? ['waterRow'] : []}
      />
    </>
  )
}

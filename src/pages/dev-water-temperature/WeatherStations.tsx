import { useCallback, useMemo, useRef, useState, type ReactNode } from 'react'
import { Download, Info, Loader2 } from 'lucide-react'
import { RangeControls } from '@pgmaps/geo-toolkit/ui'
import { ChartArea, TimeSeriesChart } from './Charts'
import { AnchoredPopover } from '@/components/ui/anchored-popover'
import { Button } from '@/components/ui/button'
import { ColumnHeader, EngineeringTable } from '@/components/ui/engineering-table'
import {
  DashboardActions,
  DashboardLayoutPicker,
  DashboardRow,
  DashboardWorkspace,
  useDashboardLayout,
} from '@/components/ui/dashboard-workspace'
import { TableFrame } from '@/components/ui/table-frame'
import { PaginationControls } from '@/components/ui/pagination-controls'
import { StyledSelect } from '@/components/ui/form-field'
import { MapPaneLegend, type KeyItem } from '@/components/ui/map-key'
import {
  Map as StationMap,
  MapControls,
  MapMarker,
  MapScaleBar,
  MarkerContent,
  MarkerTooltip,
} from '@/components/ui/map'
import { InlineAlert, SearchInput } from '@/components/ui/map-panels'
import { ListState, ResultRow } from '@/components/ui/result-list'
import { TilePane } from '@/components/ui/tiled-workspace'
import { downloadText } from '@/lib/download'
import { dateColumn, numberColumn, textColumn } from '@/components/map/tableColumns'
import { defineTableSource, MapTableBridge, useMapTable, useMapTableState } from '@/components/map/useMapTable'
import { cn } from '@/lib/utils'
import { FitStations } from './FitStations'
import { NechakoOutline, type useNechakoBoundary } from './NechakoScope'
import { MapTableSwitch } from '@/components/map/MapTableSwitch'
import { WEATHER_EXPLORER_URL } from './source'
import type { DateRange } from './data'
import { useSourceResource } from './useSourceResource'
import { MeasuredComparison } from './MeasuredComparison'
import { barSelectClass, WEATHER_COLUMNS, WEATHER_DASHBOARD, type WeatherPane } from './workspace'
import {
  COLOCATED_IDS,
  latestWeatherRange,
  loadWeatherRange,
  loadWeatherStations,
  displayUnit,
  MAX_WEATHER_DAYS,
  QC_MEANINGS,
  variableLabel,
  weatherChartRows,
  weatherCodes,
  weatherCsv,
  weatherRangeError,
  weatherShown,
  weatherValue,
  type WeatherFilter,
  type WeatherStation,
} from './weatherData'

const dateFormat = new Intl.DateTimeFormat('en-CA', { month: 'short', day: 'numeric', timeZone: 'UTC' })
const number = (value: number) => value.toLocaleString('en-CA')
/** The table scrolls in its pane, so a page is what stays quick to draw, not what fits. */
const PAGE_SIZE = 100
/** One colour per marker state, read by the markers, the legend and the table. */
const MARKER_COLORS = { selected: '#0284c7', published: '#059669', metadata: '#64748b' } as const
const NECHAKO_COLOR = '#168888'
const STATION_COLUMNS = [
  textColumn<WeatherStation>('code', 'Station', (station) => station.id),
  textColumn<WeatherStation>('name', 'Name', (station) => station.name),
  dateColumn<WeatherStation>('start', 'First day', (station) => station.range?.[0] ?? ''),
  dateColumn<WeatherStation>('end', 'Last day', (station) => station.range?.[1] ?? ''),
  numberColumn<WeatherStation>('records', 'Readings', (station) => station.records),
]

const legendItems = (watershed: boolean): KeyItem[] => [
  { label: 'Selected', color: MARKER_COLORS.selected },
  { label: 'Readings published', color: MARKER_COLORS.published },
  { label: 'Metadata only', color: MARKER_COLORS.metadata },
  ...(watershed ? [{ label: 'Nechako watershed', color: NECHAKO_COLOR, shape: 'line' as const }] : []),
]

const offsetMinutes = (offset: string) =>
  (offset[0] === '-' ? -1 : 1) * (Number(offset.slice(1, 3)) * 60 + Number(offset.slice(4)))
/** One supplied offset is the axis' own zone; several are drawn in UTC. */
const axisZone = (station: WeatherStation) => (station.offsets.length === 1 ? `UTC${station.offsets[0]}` : 'UTC')

const coverage = (station: WeatherStation) =>
  station.range ? `Through ${station.range[1]}` : 'Awaiting processed data'

type WeatherData = Awaited<ReturnType<typeof loadWeatherRange>>
type AssessedReading = { row: WeatherData['rows'][number]; codes: string[]; value: number | null }

/** What was chosen for one station; another station starts from its own first variable and last month. */
interface Choice {
  stationId: string
  variable?: string
  filter?: WeatherFilter
  /** The dates in the fields, read once they are a valid range. */
  draft?: DateRange
  range?: DateRange
}

/** The chosen station's variable, quality filter and dates, and the readings they give. */
function useStationReadings(station: WeatherStation | undefined) {
  const [chosen, setChosen] = useState<Choice>({ stationId: '' })
  const own = chosen.stationId === station?.id ? chosen : null
  const latest = useMemo(() => (station ? latestWeatherRange(station) : null), [station])
  const variable = own?.variable ?? station?.variables[0] ?? ''
  const filter = own?.filter ?? 'all'
  const draft = own?.draft ?? latest
  const range = own?.range ?? latest
  const choose = (next: Omit<Choice, 'stationId'>) => station && setChosen({ ...own, ...next, stationId: station.id })
  const extent = station?.range ?? null
  // A date input reports only whole dates, and a read covers at most a few monthly files, so a
  // valid range is read as soon as it is entered: no separate Apply step.
  const chooseRange = (next: DateRange) =>
    choose({
      draft: next,
      range: !weatherRangeError(next, extent) && next?.join() !== range?.join() ? next : range,
    })
  const load = useCallback(
    (signal: AbortSignal) => (station && range ? loadWeatherRange(station, range, signal) : Promise.resolve(null)),
    [station, range],
  )
  const source = useSourceResource(station && range ? load : null)
  // The last readings loaded stay up, faded, while the next date range loads, so the panes do not
  // fall back to a loading line.
  const [held, setHeld] = useState<{ stationId: string; data: WeatherData; range: DateRange } | null>(null)
  if (station && source.data && held?.data !== source.data) setHeld({ stationId: station.id, data: source.data, range })
  const shown = source.error || held?.stationId !== station?.id ? null : held
  const assessed = useMemo<AssessedReading[]>(
    () =>
      shown?.data.rows.map((row) => ({
        row,
        codes: weatherCodes(row, variable),
        value: weatherValue(row, variable),
      })) ?? [],
    [shown, variable],
  )
  const selection = useMemo(() => assessed.filter(({ codes }) => weatherShown(codes, filter)), [assessed, filter])
  const codeCounts = useMemo(() => {
    const counts = new Map<string, number>()
    for (const { codes } of assessed) for (const code of new Set(codes)) counts.set(code, (counts.get(code) ?? 0) + 1)
    return [...counts].sort(([a], [b]) => a.localeCompare(b))
  }, [assessed])
  return {
    variable,
    filter,
    draft,
    rangeError: weatherRangeError(draft, extent),
    choose,
    chooseRange,
    latest,
    source,
    shown,
    assessed,
    selection,
    codeCounts,
  }
}

export function WeatherStations({ boundary }: { boundary: ReturnType<typeof useNechakoBoundary> }) {
  const layout = useDashboardLayout(WEATHER_DASHBOARD)
  const catalog = useSourceResource(loadWeatherStations)
  const [selectedId, setSelectedId] = useState('')
  const [search, setSearch] = useState('')
  const scoped = useMemo(() => catalog.data ?? [], [catalog.data])
  const filtered = useMemo(
    () =>
      scoped.filter((station) => `${station.id} ${station.name}`.toLowerCase().includes(search.trim().toLowerCase())),
    [scoped, search],
  )
  const station =
    scoped.find((item) => item.id === selectedId) ??
    scoped.find((item) => item.id === '02FW005') ??
    scoped.find((item) => item.range) ??
    scoped[0]

  const tableState = useMapTableState({ url: false, initialHeight: 180 })
  const sources = useMemo(
    () => [
      defineTableSource<WeatherStation>({
        id: 'weather-stations',
        label: 'Weather stations',
        color: MARKER_COLORS.selected,
        shape: 'point',
        rows: filtered,
        columns: STATION_COLUMNS,
        getRowId: (item) => item.id,
        getRowCenter: (item) => [item.longitude, item.latitude],
        flyZoom: 9,
        exportFileName: 'unbc-weather-stations',
      }),
    ],
    [filtered],
  )
  const table = useMapTable({
    sources,
    state: tableState,
    selectedRowId: station?.id ?? null,
    onSelectRow: (item: WeatherStation) => setSelectedId(item.id),
    fill: true,
  })

  const readings = useStationReadings(station)
  const { variable, filter, draft, chooseRange, source, shown, assessed, selection } = readings
  const published = station?.range ?? null
  const zones = station?.offsets.map((offset) => `UTC${offset}`).join(', ')
  const compared = Boolean(published) && COLOCATED_IDS.some((id) => id === station?.id)
  const unitOf = (key: string) => displayUnit(shown?.data.units[key] || station?.units[key])
  const variableOption = (key: string) => {
    const unit = unitOf(key)
    return `${variableLabel(key)}${unit ? ` (${unit})` : ''}`
  }
  // A new station, range, variable or filter starts from its first page and the whole range.
  const viewKey = `${station?.id}/${shown?.range?.join()}/${variable}/${filter}`

  const contents: Partial<Record<WeatherPane, ReactNode>> = {
    map: (
      <TilePane
        title="Weather stations"
        heading={<span className="truncate text-sm font-semibold">Stations</span>}
        actions={<MapTableSwitch table={table} label="Show weather stations as" />}
      >
        {() => (
          <>
            <div
              hidden={Boolean(table.activeSource)}
              className="relative min-h-0 flex-1 overflow-hidden rounded-lg border"
            >
              <StationMap
                center={[-123.8, 54.1]}
                zoom={5.4}
                controls={
                  <MapControls position="top-right" showZoom showCompass={false}>
                    <FitStations stations={scoped} fitOnLoad />
                  </MapControls>
                }
                deferResize={table.deferResize}
              >
                <MapTableBridge table={table} />
                <MapScaleBar position="bottom-left" />
                <NechakoOutline boundary={boundary.boundary} />
                {filtered.map((item) => (
                  <MapMarker key={item.id} longitude={item.longitude} latitude={item.latitude} anchor="center">
                    <MarkerContent>
                      <button
                        type="button"
                        aria-label={`Map weather station ${item.name}`}
                        aria-pressed={item.id === station?.id}
                        onClick={() => setSelectedId(item.id)}
                        className="size-4 rounded-full border-2 border-white shadow-md focus-visible:outline focus-visible:outline-2 focus-visible:outline-ring"
                        style={{
                          backgroundColor:
                            MARKER_COLORS[item.id === station?.id ? 'selected' : item.range ? 'published' : 'metadata'],
                        }}
                      />
                    </MarkerContent>
                    <MarkerTooltip>
                      <div className="font-semibold leading-5">{item.name}</div>
                      <div className="mt-1 text-muted-foreground">
                        {item.id} · {coverage(item)}
                      </div>
                    </MarkerTooltip>
                  </MapMarker>
                ))}
                <MapPaneLegend legend={{ title: 'Map', items: legendItems(Boolean(boundary.boundary)) }} />
              </StationMap>
            </div>
            {table.activeSource && (
              <div className="min-h-0 flex-1 overflow-hidden rounded-lg border">{table.layout.bottomPane}</div>
            )}
          </>
        )}
      </TilePane>
    ),
    list: (
      <TilePane
        title="Weather station browser"
        heading={<span className="truncate text-sm font-semibold">Station list</span>}
        aside={`${number(filtered.length)} ${filtered.length === 1 ? 'station' : 'stations'}`}
      >
        {() => (
          <>
            <SearchInput
              value={search}
              onChange={(event) => setSearch(event.target.value)}
              placeholder="Search weather stations"
              aria-label="Search weather stations"
            />
            {catalog.error && (
              <InlineAlert tone="error" title="Weather station catalog unavailable">
                {catalog.error}
                <Button variant="outline" size="sm" className="ml-2" onClick={catalog.retry}>
                  Retry
                </Button>
              </InlineAlert>
            )}

            <div aria-label="Weather station list" className="mt-2 min-h-0 flex-1 overflow-y-auto">
              {catalog.loading ? (
                <ListState loading />
              ) : !catalog.error && !filtered.length ? (
                <ListState empty emptyLabel="No weather stations match this search." />
              ) : (
                filtered.map((item) => (
                  <ResultRow
                    key={item.id}
                    title={item.name}
                    subtitle={`${item.id} · ${coverage(item)}`}
                    selected={item.id === station?.id}
                    onClick={() => setSelectedId(item.id)}
                  />
                ))
              )}
            </div>
          </>
        )}
      </TilePane>
    ),
    chart: (
      <TilePane
        title="Weather observations"
        heading={
          published && (
            <StyledSelect
              aria-label="Weather variable"
              title="Weather variable"
              className={barSelectClass('w-72 shrink')}
              value={variable}
              onChange={(event) => readings.choose({ variable: event.target.value })}
            >
              {station?.variables.map((key) => (
                <option key={key} value={key}>
                  {variableOption(key)}
                </option>
              ))}
            </StyledSelect>
          )
        }
        help={station && <WeatherSources station={station} />}
      >
        {() =>
          station && (
            <>
              <div className="mb-2 flex shrink-0 flex-wrap items-start gap-x-4 gap-y-2">
                <div className="min-w-0 flex-1 basis-64 text-xs text-muted-foreground">
                  <p>
                    <span className="text-sm font-semibold text-foreground">{station.name}</span> · {station.id} ·{' '}
                    {station.latitude.toFixed(5)}°, {station.longitude.toFixed(5)}°
                    {station.range && (
                      <>
                        {' '}
                        · {station.range[0]} to {station.range[1]} · {number(station.records)} published readings
                        {zones && ` · ${zones} as supplied`}
                      </>
                    )}
                  </p>
                  {shown && (
                    <div className="flex items-center gap-1">
                      {' '}
                      <ReadingsStatus
                        assessed={assessed}
                        selection={selection}
                        station={station}
                        loading={source.loading}
                      />
                      <QualityCodeSummary counts={readings.codeCounts} />
                    </div>
                  )}
                </div>
                <div role="group" aria-label="Downloads" className="flex flex-wrap gap-2">
                  {station.range && (
                    <Button
                      variant="outline"
                      size="sm"
                      disabled={!shown || !selection.length}
                      onClick={() =>
                        shown &&
                        downloadText(
                          weatherCsv(
                            shown.data.fields,
                            shown.data.units,
                            selection.map(({ row }) => row),
                          ),
                          `unbc-weather-${station.id}-${shown.range?.[0]}-to-${shown.range?.[1]}-${filter}.csv`,
                          'text/csv;charset=utf-8',
                        )
                      }
                    >
                      <Download className="size-4" aria-hidden="true" />
                      Download selection
                    </Button>
                  )}
                  {station.files.map((file) => (
                    <Button asChild key={file.url} variant="outline" size="sm">
                      <a href={file.url} title={file.name}>
                        Original {file.url.endsWith('.zip') ? 'ZIP' : 'CSV'}
                      </a>
                    </Button>
                  ))}
                  {station.metadataUrl && (
                    <Button asChild variant="outline" size="sm">
                      <a href={station.metadataUrl}>Station metadata</a>
                    </Button>
                  )}
                </div>
              </div>
              {readings.rangeError && published && (
                <p role="status" className="mb-2 shrink-0 text-xs text-destructive">
                  {readings.rangeError}
                </p>
              )}
              {!published ? (
                <InlineAlert title="Awaiting processed data">UNBC has published this station’s metadata.</InlineAlert>
              ) : source.error ? (
                <InlineAlert tone="error" title="Could not load observations">
                  {source.error}
                  <Button variant="outline" size="sm" className="ml-2" onClick={source.retry}>
                    Retry
                  </Button>
                </InlineAlert>
              ) : !shown ? (
                <div className="flex flex-1 items-center justify-center">
                  <InlineAlert loading>Loading weather observations…</InlineAlert>
                </div>
              ) : (
                <div
                  aria-busy={source.loading}
                  className={cn('flex min-h-0 flex-1 flex-col', source.loading && 'opacity-60')}
                >
                  <ReadingsChart
                    key={viewKey}
                    data={shown.data}
                    station={station}
                    variable={variable}
                    filter={filter}
                  />
                </div>
              )}
            </>
          )
        }
      </TilePane>
    ),
    weatherRow: (
      <DashboardRow
        id="weather-row"
        layout={layout}
        panes={[
          {
            id: 'table',
            label: 'readings',
            min: 260,
            size: 1.35,
            stackedHeight: 360,
            content: (
              <ReadingsTable
                key={viewKey}
                selection={selection}
                unit={unitOf(variable)}
                loading={source.loading}
                loaded={Boolean(shown)}
              />
            ),
          },
          {
            id: 'comparison',
            label: 'water comparison',
            hidden: !compared,
            min: 260,
            stackedHeight: 340,
            content:
              compared && station && shown?.range && !layout.hidden.includes('comparison') ? (
                <MeasuredComparison
                  key={`${station.id}/${shown.range.join()}`}
                  station={station}
                  range={shown.range}
                  weatherRows={shown.data.rows}
                />
              ) : (
                <TilePane title="Co-located temperature comparison">
                  {() => <ListState loading={source.loading} empty emptyLabel="No readings loaded." />}
                </TilePane>
              ),
          },
        ]}
      />
    ),
  }

  return (
    <>
      <DashboardActions width={published ? 700 : undefined}>
        {published && (
          <>
            <RangeControls
              label="Weather dates"
              presetLabel="Weather date presets"
              start={{
                label: 'From (source date)',
                type: 'date',
                value: draft?.[0] ?? '',
                min: published[0],
                max: published[1],
              }}
              end={{
                label: 'To (source date)',
                type: 'date',
                value: draft?.[1] ?? '',
                min: published[0],
                max: published[1],
              }}
              onChange={(field, value) =>
                chooseRange(field === 'start' ? [value, draft?.[1] ?? ''] : [draft?.[0] ?? '', value])
              }
              presets={[{ id: 'latest', label: 'Latest month', title: "The last month of this station's record" }]}
              onPreset={() => chooseRange(readings.latest)}
            />
            <div className="flex items-center gap-1 text-xs text-muted-foreground">
              <span aria-hidden="true">Quality</span>
              <StyledSelect
                aria-label="Quality codes"
                className={barSelectClass('w-44')}
                value={filter}
                onChange={(event) => readings.choose({ filter: event.target.value as WeatherFilter })}
              >
                <option value="all">All observations</option>
                <option value="pass">Pass only (P)</option>
                <option value="flagged">Other supplied codes</option>
              </StyledSelect>
            </div>
          </>
        )}
        <DashboardLayoutPicker config={WEATHER_DASHBOARD} layout={layout} label="Weather dashboard layout" />
      </DashboardActions>
      <DashboardWorkspace
        columns={WEATHER_COLUMNS}
        contents={contents}
        layout={layout}
        alsoHidden={
          published && (!layout.hidden.includes('table') || (compared && !layout.hidden.includes('comparison')))
            ? []
            : ['weatherRow']
        }
      />
    </>
  )
}

/** How many readings the chart and table show, and the zone their times are in. */
function ReadingsStatus({
  assessed,
  selection,
  station,
  loading,
}: {
  assessed: AssessedReading[]
  selection: AssessedReading[]
  station: WeatherStation
  loading: boolean
}) {
  const missing = assessed.filter(({ value }) => value === null).length
  return (
    <p role="status">
      {selection.length === assessed.length
        ? `${number(assessed.length)} readings`
        : `${number(selection.length)} of ${number(assessed.length)} readings`}
      {missing > 0 && ` · ${number(missing)} missing or non-numeric`} · times in {axisZone(station)}
      {loading && (
        <span className="inline-flex items-center gap-1">
          &nbsp;· <Loader2 className="size-3 animate-spin" aria-hidden="true" /> loading the new dates…
        </span>
      )}
    </p>
  )
}

/** Where the readings come from, and the regional station to read them against. */
function WeatherSources({ station }: { station: WeatherStation }) {
  return (
    <div className="space-y-2">
      <p>
        One station and variable at the source interval, for up to {MAX_WEATHER_DAYS} days at a time. The original
        downloads hold the whole record.
      </p>
      <p>
        Source:{' '}
        <a className="underline" href={WEATHER_EXPLORER_URL} target="_blank" rel="noreferrer">
          UNBC weather explorer
        </a>
        {station.coordinateSource && <span> · Location from {station.coordinateSource}</span>}
      </p>
      <p>
        Regional reference, not this station:{' '}
        <a
          className="underline"
          href="https://api.weather.gc.ca/collections/climate-stations/items/1096454?f=html"
          target="_blank"
          rel="noreferrer"
        >
          ECCC Prince George Massey climate station
        </a>
      </p>
    </div>
  )
}

/** What the supplied quality codes mean and how often each appears, beside the filter they explain. */
function QualityCodeSummary({ counts }: { counts: [string, number][] }) {
  const anchor = useRef<HTMLButtonElement>(null)
  const [open, setOpen] = useState(false)
  return (
    <>
      <button
        ref={anchor}
        type="button"
        aria-label="Quality code summary"
        aria-expanded={open}
        onClick={() => setOpen(!open)}
        className="relative inline-flex size-5 items-center justify-center rounded-full text-muted-foreground hover:text-foreground focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring touch:after:absolute touch:after:-inset-3 touch:after:content-['']"
      >
        <Info className="size-4" aria-hidden="true" />
      </button>
      <AnchoredPopover
        anchorRef={anchor}
        open={open}
        onClose={() => setOpen(false)}
        align="end"
        width={300}
        role="dialog"
        ariaLabel="Quality code summary"
        className="z-workspace-popover space-y-2 p-3 text-xs"
      >
        <p className="font-semibold">Quality codes in this date range</p>
        <p className="text-muted-foreground">
          UNBC’s supplied codes describe quality or conditions such as visits or nighttime. Counts include every reading
          in the date range, whatever the filter shows.
        </p>
        {counts.length ? (
          <dl className="grid grid-cols-[auto_1fr_auto] gap-x-3 gap-y-1">
            {counts.map(([code, count]) => (
              <div key={code} className="contents">
                <dt className="font-mono">{code}</dt>
                <dd>{QC_MEANINGS[code] ?? 'Supplied code'}</dd>
                <dd className="text-right tabular-nums">{number(count)}</dd>
              </div>
            ))}
          </dl>
        ) : (
          <p className="text-muted-foreground">No quality codes supplied for these readings.</p>
        )}
      </AnchoredPopover>
    </>
  )
}

function ReadingsChart({
  data,
  station,
  variable,
  filter,
}: {
  data: WeatherData
  station: WeatherStation
  variable: string
  filter: WeatherFilter
}) {
  const [zoom, setZoom] = useState<readonly [number, number] | null>(null)
  const points = useMemo(() => weatherChartRows(data.rows, variable, filter), [data.rows, variable, filter])
  const unit = displayUnit(data.units[variable] || station.units[variable])
  const label = variableLabel(variable)
  const axisOffset = station.offsets.length === 1 ? offsetMinutes(station.offsets[0]) * 60_000 : 0
  const zone = axisZone(station)
  const displayStamps = useMemo(
    () => new Map(data.rows.map((row) => [row.time, `${row.stamp} UTC${row.offset}`])),
    [data.rows],
  )
  if (!points.some((point) => point.reading !== null))
    return (
      <div className="flex flex-1 items-center justify-center">
        <ListState empty emptyLabel="No numeric values match the selected dates and quality filter." />
      </div>
    )
  return (
    <ChartArea>
      {(height) => (
        <TimeSeriesChart
          height={height}
          rows={points}
          series={[{ id: 'reading', label, color: MARKER_COLORS.selected }]}
          range={zoom}
          onRange={setZoom}
          label={`${station.name} ${label}${unit ? ` (${unit})` : ''} time series at the original interval`}
          figureUnit={unit}
          figureDescription={`Station ${station.id} · Quality filter ${filter} · Axis ${zone}. Missing and excluded readings are gaps.`}
          figureTimeZone={zone}
          figureDate={(time) => new Date(time + axisOffset).toISOString().slice(0, 16).replace('T', ' ')}
          // The zone is printed above the chart: an axis label here sits under the navigator.
          xAxis={{ format: (time) => dateFormat.format(time + axisOffset) }}
          showPoints={filter !== 'all' || points.length <= 100}
          formatTooltipX={(time) => displayStamps.get(time) ?? new Date(time).toISOString()}
          formatValue={(value) => (unit ? `${value} ${unit}` : String(value))}
        />
      )}
    </ChartArea>
  )
}

function ReadingsTable({
  selection,
  unit,
  loading,
  loaded,
}: {
  selection: AssessedReading[]
  unit: string | undefined
  loading: boolean
  loaded: boolean
}) {
  const [page, setPage] = useState(0)
  return (
    <TilePane
      title="Readings"
      actions={
        selection.length > 0 && (
          <PaginationControls
            page={page}
            pageCount={Math.ceil(selection.length / PAGE_SIZE)}
            onPageChange={setPage}
            label="Weather observation pages"
            layout="summary-first"
            className="flex-nowrap border-0 bg-transparent p-0"
            formatPage={(current) =>
              `${number(current * PAGE_SIZE + 1)}–${number(Math.min((current + 1) * PAGE_SIZE, selection.length))} of ${number(selection.length)}`
            }
          />
        )
      }
    >
      {() =>
        selection.length ? (
          <TableFrame fill className={loading ? 'opacity-60' : undefined}>
            <EngineeringTable rowHeaders>
              <caption className="sr-only">Weather observations</caption>
              <thead>
                <tr>
                  <ColumnHeader label="Timestamp as supplied" className="text-left" />
                  <ColumnHeader label="Value" unit={unit} />
                  <ColumnHeader label="QC codes" className="text-left" />
                  <ColumnHeader label="Data ID" className="text-left" />
                </tr>
              </thead>
              <tbody>
                {selection.slice(page * PAGE_SIZE, (page + 1) * PAGE_SIZE).map(({ row, codes, value }, index) => (
                  <tr key={`${row.time}-${index}`}>
                    <th scope="row" className="font-mono">
                      {row.stamp} {row.offset}
                    </th>
                    <td>{value ?? 'Missing'}</td>
                    <td className="text-left">{codes.join(', ') || '—'}</td>
                    <td className="text-left">{row.values.Data_ID || '—'}</td>
                  </tr>
                ))}
              </tbody>
            </EngineeringTable>
          </TableFrame>
        ) : loading ? (
          <ListState loading />
        ) : (
          <ListState empty emptyLabel={loaded ? 'No readings match the quality filter.' : 'No readings loaded.'} />
        )
      }
    </TilePane>
  )
}

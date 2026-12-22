import { FigureMenu } from '@/components/FigureMenu'
import * as plots from '@/lib/plotExport'
import { ResponsiveToolbar } from '@/components/ui/responsive-toolbar'
import { useEffect, useMemo, useRef, useState } from 'react'
import { Link, useSearchParams } from 'react-router-dom'
import { ArrowLeft, Info, Download, LayoutGrid, List, RefreshCw, RotateCcw, X } from 'lucide-react'
import { DashboardToolbar } from '@pgmaps/geo-toolkit/ui'
import { type BBox } from '@pgmaps/geo-toolkit/calculations'
import { SelectableBarChart } from '@pgmaps/geo-toolkit/visualizations/react'
import { useDocumentTitle } from '@/hooks/useDocumentTitle'
import { useUrlParamSync } from '@/hooks/useUrlState'
import { useMediaQuery } from '@/hooks/useMediaQuery'
import { ToolState } from '@/lib/state/web/ToolState'
import { useRead } from '@/lib/state/web/hooks'
import { MapTableBridge, useMapTable, defineTableSource } from '@/components/map/useMapTable'
import { numberColumn, textColumn, dateColumn } from '@/components/map/tableColumns'
import { Button } from '@/components/ui/button'
import { FORM_INPUT_CLASS } from '@/components/ui/form-field'
import { FullscreenButton, FullscreenPanel, useElementFullscreen } from '@/components/ui/fullscreen-panel'
import { InlineAlert, SearchInput } from '@/components/ui/map-panels'
import { ListState, ResultRow } from '@/components/ui/result-list'
import { VirtualResultList } from '@/components/ui/virtual-result-list'
import { StatGroup } from '@/components/ui/stat-group'
import { ResizableSplit } from '@/components/ui/resizable-split'
import { SegmentedControl } from '@/components/ui/segmented-control'
import { StyledSelect } from '@/components/ui/styled-select'
import { downloadText } from '@/lib/download'
import { cn } from '@/lib/utils'
import { areasAtom, stationsAtom } from './dev-gov-air/state/air'
import { AirMap, type CameraTarget } from './dev-gov-air/AirMap'
import { AqhiCard } from './dev-gov-air/AqhiCard'
import { Details } from './dev-gov-air/Details'
import { HealthMessages, ViewScale } from './dev-gov-air/Legend'
import {
  areaRecords,
  byValue,
  classCounts,
  classMatches,
  inBounds,
  matches,
  PERIODS,
  recordsCsv,
  regionById,
  REGIONS,
  stationRecords,
  summarize,
  type AirRecord,
  type Period,
} from './dev-gov-air/dashboard'
import { fieldLabel, fieldUnit, viewById, type ViewId } from './dev-gov-air/views'
import { ageText, localHour } from './dev-gov-air/time'
import type { AqhiArea, Station } from './dev-gov-air/records'

const desktopQuery = '(min-width: 1024px)'
/** The source maps poll every 5 minutes for an hourly feed; 10 minutes keeps up without doubling the load. */
const REFRESH_MS = 10 * 60_000
const empty: never[] = []

const VIEW_GROUPS: { label: string; ids: ViewId[] }[] = [
  { label: 'Health index', ids: ['aqhi'] },
  { label: 'Hourly', ids: ['pm25', 'pm10', 'o3', 'no2', 'so2', 'trs'] },
  { label: 'Rolling averages', ids: ['pm25-24hr', 'pm10-24hr', 'o3-8hr'] },
  { label: 'Stations', ids: ['stations'] },
]

export default function DevGovAir() {
  return (
    <ToolState>
      <AirDashboard />
    </ToolState>
  )
}

function useLoaded<T, R extends { data: { items: T[] } | undefined }>(read: R) {
  return { ...read, items: read.data?.items ?? (empty as T[]) }
}

const useStations = () => useRead(stationsAtom)
const useAreas = () => useRead(areasAtom)

function AirDashboard() {
  const [params] = useSearchParams()
  const [viewId, setViewId] = useState<ViewId>(() => viewById(params.get('view')).id)
  const view = viewById(viewId)
  const [selectedId, setSelectedId] = useState(() => params.get('id') ?? params.get('row'))
  const [regionId, setRegionId] = useState(() => regionById(params.get('region')).id)
  const [period, setPeriod] = useState<Period>(() => {
    const p = params.get('period') as Period | null
    return p && PERIODS.includes(p) ? p : 'now'
  })
  useDocumentTitle(`${view.tab} · B.C. air quality · PGMaps`)
  useUrlParamSync({
    view: view.id === 'aqhi' ? null : view.id,
    id: selectedId,
    region: regionId === 'province' ? null : regionId,
    period: view.kind === 'aqhi' && period !== 'now' ? period : null,
    // Keep an open table on the same feed as the map when switching views.
    table: params.has('table') ? (view.kind === 'aqhi' ? 'aqhi' : 'stations') : null,
    row: params.has('row') ? selectedId : null,
  })

  const { ref, fullscreen, toggle } = useElementFullscreen<HTMLDivElement>()
  const desktop = useMediaQuery(desktopQuery)
  const [infoOpen, setInfoOpen] = useState(false)
  const [container, setContainer] = useState<HTMLElement | null>(null)
  const stations = useLoaded<Station, ReturnType<typeof useStations>>(useStations())
  const areas = useLoaded<AqhiArea, ReturnType<typeof useAreas>>(useAreas())
  const [search, setSearch] = useState('')
  const [classId, setClassId] = useState<string | null>(null)
  const [bounds, setBounds] = useState<BBox | null>(null)
  const [follow, setFollow] = useState(false)
  const [cards, setCards] = useState(false)
  const [target, setTarget] = useState<CameraTarget>(() => regionById(regionId))
  const showRegion = (id: string) => {
    const region = regionById(id)
    setRegionId(region.id)
    // A repeated choice should reframe the map even after a manual pan.
    setTarget({ ...region })
  }

  const source = view.kind === 'aqhi' ? areas : stations
  const now = source.data?.loaded.getTime() ?? 0
  const records = useMemo(
    () => (view.kind === 'aqhi' ? areaRecords(areas.items, period, now) : stationRecords(view, stations.items, now)),
    [view, areas.items, stations.items, period, now],
  )
  const extent = follow ? bounds : null
  const scoped = useMemo(
    () => records.filter((r) => matches(r, search) && inBounds(r, extent)),
    [records, search, extent],
  )
  const shownRecords = useMemo(() => scoped.filter((r) => classMatches(r, classId)).sort(byValue), [scoped, classId])
  const shown = useMemo(() => new Set(shownRecords.map((r) => r.id)), [shownRecords])
  const counts = useMemo(() => classCounts(view, scoped), [view, scoped])
  const summary = summarize(view, scoped)
  const selected = records.find((r) => r.id === selectedId) ?? null
  const detailsRef = useRef<HTMLDivElement>(null)
  // On a phone the details are below both the map and list, including for catalog links.
  const stackedSelection = !desktop && !params.has('table') ? selected?.id : undefined
  useEffect(() => {
    if (stackedSelection) detailsRef.current?.scrollIntoView({ block: 'start' })
  }, [stackedSelection])
  const firstArea = areas.items[0]
  const forecastLabels = useMemo(
    () => firstArea?.forecasts.map((f) => f.label) ?? ['Today', 'Tonight', 'Tomorrow', 'Tomorrow night'],
    [firstArea],
  )

  const refresh = () => {
    stations.retry()
    areas.retry()
  }
  useEffect(() => {
    const timer = window.setInterval(() => {
      if (document.visibilityState === 'visible') refresh()
    }, REFRESH_MS)
    return () => window.clearInterval(timer)
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [stations.retry, areas.retry])

  const changeView = (next: ViewId) => {
    const nextView = viewById(next)
    setViewId(next)
    setClassId(null)
    // A station stays selected across pollutant views; an AQHI area and a station are different things.
    if (nextView.kind !== view.kind) setSelectedId(null)
  }
  // Points drawn on top of each other when one was clicked, offered beside it as the source's pager did.
  const [nearby, setNearby] = useState<string[]>([])
  const choose = (id: string | null, others: string[] = []) => {
    setSelectedId(id)
    setNearby(id ? [id, ...others] : [])
  }
  const zoomTo = (record: AirRecord) =>
    setTarget({
      bbox: [record.longitude - 0.08, record.latitude - 0.05, record.longitude + 0.08, record.latitude + 0.05],
      maxZoom: 11,
    })
  const reset = () => {
    setSearch('')
    setClassId(null)
    setFollow(false)
    setSelectedId(null)
    setPeriod('now')
    showRegion('province')
  }

  const errors = [
    ['AQHI', areas],
    ['Stations', stations],
  ] as const
  const alerts = errors.flatMap(([name, state]) =>
    state.error && !state.loading ? [`${name}: ${state.error}${state.data ? ' Showing the previous read.' : ''}`] : [],
  )
  const snapshot = view.kind === 'station' && stations.data?.via === 'snapshot' ? stations.data : null

  const tableSources = useMemo(
    () =>
      view.kind === 'aqhi'
        ? [
            defineTableSource<AirRecord>({
              id: 'aqhi',
              label: 'AQHI areas',
              rows: shownRecords,
              getRowId: (r) => r.id,
              getRowCenter: (r) => [r.longitude, r.latitude],
              exportFileName: 'bc-aqhi',
              columns: [
                textColumn<AirRecord>('area', 'AQHI area', (r) => r.name),
                numberColumn<AirRecord>('now', 'Observed', (r) => r.area!.value, { format: (v) => v.toFixed(2) }),
                textColumn<AirRecord>('risk', 'Risk', (r) => r.area!.risk),
                ...forecastLabels.map((label, i) =>
                  textColumn<AirRecord>(`f${i}`, `Max ${label}`, (r) => r.area!.forecasts[i]?.text ?? ''),
                ),
                dateColumn<AirRecord>('observed', 'Hour ending', (r) => r.observed),
              ],
            }),
          ]
        : [
            defineTableSource<AirRecord>({
              id: 'stations',
              label: 'Monitoring stations',
              rows: shownRecords,
              getRowId: (r) => r.id,
              getRowCenter: (r) => [r.longitude, r.latitude],
              exportFileName: `bc-air-${view.id}`,
              columns: [
                textColumn<AirRecord>('station', 'Station', (r) => r.name),
                textColumn<AirRecord>('ems', 'EMS ID', (r) => r.id),
                textColumn<AirRecord>('city', 'City', (r) => r.station!.city),
                textColumn<AirRecord>('owner', 'Owner', (r) => r.station!.owner),
                ...['PM25', 'PM25_24', 'PM10', 'PM10_24', 'O3', 'O3_8', 'NO2', 'SO2', 'TRS', 'H2S', 'CO'].map((field) =>
                  numberColumn<AirRecord>(
                    field,
                    `${fieldLabel(field)} (${fieldUnit(field)})`,
                    (r) => r.station!.values[field],
                  ),
                ),
                numberColumn<AirRecord>('temp', 'Temp (°C)', (r) => r.station!.values.TEMP),
                dateColumn<AirRecord>('observed', 'Hour ending', (r) => r.observed),
              ],
            }),
          ],
    [view, shownRecords, forecastLabels],
  )
  const table = useMapTable({
    sources: tableSources,
    inlineButton: true,
    selectedRowId: selectedId,
    onSelectRow: (row: AirRecord) => choose(row.id),
    flyOnSelect: false,
    buttonSize: 'field',
  })

  const map = (
    <AirMap
      view={view}
      records={records}
      shown={shown}
      selectedId={selectedId}
      onSelect={choose}
      target={target}
      onShowProvince={() => showRegion('province')}
      onBounds={setBounds}
      tableAction={table.action}
      tableBridge={<MapTableBridge table={table} />}
      deferResize={table.deferResize}
      periodLabel={period === 'now' ? 'Observed' : `Maximum ${forecastLabels[Number(period)] ?? 'forecast'}`}
    />
  )

  const list = (
    <FullscreenPanel
      compact
      title={view.kind === 'aqhi' ? 'AQHI areas' : 'Stations'}
      className="flex min-h-0 flex-1 flex-col px-0 pb-0 pt-2 [&>div:first-child]:px-3"
      actions={
        <div className="flex items-center gap-2">
          <label className="flex items-center gap-1.5 text-xs text-muted-foreground">
            <input type="checkbox" checked={follow} onChange={(e) => setFollow(e.target.checked)} />
            Map extent
          </label>
          {view.kind === 'aqhi' && (
            <SegmentedControl
              size="sm"
              label="Show areas as"
              value={cards ? 'cards' : 'list'}
              onChange={(next) => setCards(next === 'cards')}
              options={[
                { value: 'list', label: 'List', icon: List, iconOnly: true },
                { value: 'cards', label: 'Cards', icon: LayoutGrid, iconOnly: true },
              ]}
            />
          )}
        </div>
      }
    >
      {() => (
        <>
          <StatGroup
            className="border-y bg-muted/40 px-2 py-2"
            items={
              view.kind === 'aqhi'
                ? [
                    { label: 'Areas', value: String(summary.total), loading: areas.loading && !areas.data },
                    { label: 'Reporting', value: String(summary.reporting) },
                    { label: 'Highest', value: summary.highest?.text ?? '—' },
                  ]
                : [
                    { label: 'Stations', value: String(summary.total), loading: stations.loading && !stations.data },
                    {
                      label: view.field ? 'Reporting' : 'Not current',
                      value: String(view.field ? summary.reporting : summary.stale),
                    },
                    view.objective && view.field === view.objective.field
                      ? { label: 'Over objective', value: String(summary.aboveObjective ?? 0) }
                      : { label: 'Highest', value: summary.highest ? summary.highest.text : '—' },
                  ]
            }
          />
          <div className="border-b p-2">
            <SearchInput
              icon
              aria-label={view.kind === 'aqhi' ? 'Search AQHI areas' : 'Search stations'}
              className="h-9"
              value={search}
              placeholder={view.kind === 'aqhi' ? 'Area name…' : 'Station, city, owner or EMS ID…'}
              onChange={(e) => setSearch(e.target.value)}
              onClear={() => setSearch('')}
            />
          </div>
          <div className="min-h-0 flex-1 overflow-y-auto rounded-b-xl" data-map-sidebar-scroll="true">
            <ListState
              loading={!source.data && source.loading}
              loadingLabel="Reading the live feed…"
              empty={!shownRecords.length}
              emptyLabel={
                source.error && !source.data ? 'Air quality data is unavailable.' : 'Nothing matches this view.'
              }
              onReset={reset}
              resetLabel="Reset dashboard"
            >
              {cards && view.kind === 'aqhi' ? (
                <div className="space-y-3 p-2">
                  {shownRecords.map((r) => (
                    <button
                      key={r.id}
                      type="button"
                      onClick={() => choose(r.id)}
                      className={`w-full rounded-lg border p-2.5 text-left hover:bg-muted/50 ${r.id === selectedId ? 'ring-2 ring-primary' : ''}`}
                    >
                      <span className="mb-1.5 block text-sm font-semibold">{r.name}</span>
                      <AqhiCard area={r.area!} now={now} compact />
                    </button>
                  ))}
                </div>
              ) : (
                <VirtualResultList
                  items={shownRecords}
                  label="Air quality readings"
                  getKey={(r) => r.id}
                  estimateSize={62}
                >
                  {(r) => (
                    <ResultRow
                      title={r.name}
                      selected={r.id === selectedId}
                      accent="teal"
                      dotColor={r.color ?? undefined}
                      subtitle={r.subtitle}
                      meta={[r.text || (view.field ? '' : 'Station'), r.stale ? `${ageText(r.observed, now)}` : null]
                        .filter(Boolean)
                        .join(' · ')}
                      onClick={() => choose(r.id)}
                    />
                  )}
                </VirtualResultList>
              )}
            </ListState>
          </div>
        </>
      )}
    </FullscreenPanel>
  )

  const overview = (
    <FullscreenPanel
      compact
      title={view.kind === 'aqhi' ? 'Areas by AQHI' : view.field ? 'Stations by class' : 'About these stations'}
      className="flex min-h-0 flex-1 flex-col p-2.5"
      help={
        <>
          Select a class to show only its {view.kind === 'aqhi' ? 'areas' : 'stations'} on the map, list and table.
          Select it again to clear. Counts follow the search and, when it is on, the map extent.
        </>
      }
    >
      {() => (
        <div className="min-h-0 flex-1 space-y-3 overflow-y-auto">
          <p className="text-sm font-medium">{view.title}</p>
          {(view.kind === 'aqhi' || view.field) && (
            <>
              <FigureMenu
                build={() =>
                  plots.categories(
                    view.title,
                    'Stations',
                    counts.map((c) => c.label),
                    [{ name: 'Stations', values: counts.map((c) => c.count), colors: counts.map((c) => c.color) }],
                    true,
                  )
                }
              >
                <SelectableBarChart
                  orientation="horizontal"
                  label={`${view.tab} classes`}
                  items={counts.map((c) => ({
                    id: c.id,
                    label: c.label,
                    color: c.color,
                    value: c.count,
                    ariaLabel: `${c.label}: ${c.count}`,
                  }))}
                  selectedId={classId}
                  onSelectionChange={setClassId}
                />
              </FigureMenu>
            </>
          )}
          {view.kind === 'aqhi' || view.field ? (
            <ViewScale view={view} showList={false} />
          ) : (
            <p className="text-sm text-muted-foreground">
              Every station in the feed, with all its current readings. Select one for its readings, 30-day history and
              long-term standards.
            </p>
          )}
          {view.objective && (
            <p className="text-xs leading-5 text-muted-foreground">
              <strong className="text-foreground">
                Objective {view.objective.value} {view.objective.unit}.
              </strong>{' '}
              {view.objective.note}
            </p>
          )}
          {view.legendNote && <p className="text-xs leading-5 text-muted-foreground">{view.legendNote}</p>}
          <p className="text-xs leading-5 text-muted-foreground">
            Air quality data may be missing or delayed for reasons beyond the Province&apos;s control, including power
            or communications outages and instrument calibration or failure. Readings are unverified and may change.
          </p>
        </div>
      )}
    </FullscreenPanel>
  )

  const side = selected ? (
    <div
      ref={detailsRef}
      className="flex min-h-0 flex-1 scroll-mt-[var(--pgmaps-toolbar-top)] flex-col overflow-hidden rounded-xl border bg-card"
    >
      <Details
        key={selected.id}
        record={selected}
        view={view}
        period={period}
        onPeriod={setPeriod}
        now={now}
        onClose={() => setSelectedId(null)}
        onZoom={() => zoomTo(selected)}
        nearby={
          nearby.includes(selected.id) && nearby.length > 1
            ? nearby.flatMap((id) => records.find((r) => r.id === id) ?? [])
            : []
        }
        onPick={(id) => setSelectedId(id)}
      />
    </div>
  ) : (
    overview
  )

  const fetched = source.data
  const mapPane = { id: 'air-map', label: 'map', content: map, size: 46, min: 300, stackedHeight: 460 }
  const listPane = { id: 'air-list', label: 'list', content: list, size: 24, min: 250, stackedHeight: 420 }
  return (
    <div
      ref={ref}
      data-fullscreen={fullscreen || undefined}
      className="flex min-h-full flex-col gap-3 bg-muted/40 pgmaps-toolbar-inset pb-3 pt-[var(--pgmaps-toolbar-top)] md:pt-3 lg:h-full lg:min-h-[660px] [&[data-fullscreen]]:fixed [&[data-fullscreen]]:inset-0 [&[data-fullscreen]]:z-[1400] [&[data-fullscreen]]:h-dvh [&[data-fullscreen]]:min-h-0 [&[data-fullscreen]]:overflow-y-auto [&[data-fullscreen]]:bg-background [&[data-fullscreen]]:pt-3"
    >
      <header className="shrink-0 rounded-xl border bg-card">
        <DashboardToolbar
          title="B.C. air quality"
          className="p-2 pl-3 [&>h1]:text-lg [&>div]:min-w-0 [&[data-inline=false]>div]:w-full [&[data-inline=true]>div]:w-[77%] max-sm:[&>div]:gap-1 [&>div>button]:shrink-0"
          inlineAt={1100}
        >
          <StyledSelect
            aria-label="Map"
            className={cn(FORM_INPUT_CLASS, 'h-8 py-1 md:w-44 md:text-xs')}
            value={view.id}
            onValueChange={(next) => changeView(next as ViewId)}
          >
            {VIEW_GROUPS.map((group) => (
              <optgroup key={group.label} label={group.label}>
                {group.ids.map((id) => (
                  <option key={id} value={id}>
                    {viewById(id).tab}
                  </option>
                ))}
              </optgroup>
            ))}
          </StyledSelect>
          <StyledSelect
            aria-label="Region"
            className={cn(FORM_INPUT_CLASS, 'h-8 py-1 md:w-44 md:text-xs')}
            value={regionId}
            onValueChange={showRegion}
          >
            {REGIONS.map((region) => (
              <option key={region.id} value={region.id}>
                {region.label}
              </option>
            ))}
          </StyledSelect>
          {classId && (
            <Button
              size="field"
              variant="secondary"
              className="gap-1"
              aria-label="Clear class filter"
              onClick={() => setClassId(null)}
            >
              {counts.find((c) => c.id === classId)?.label}
              <X className="size-3" />
            </Button>
          )}
          <div className="flex min-w-0 flex-1 basis-80 items-center gap-1 [&>button]:touch:size-11 [&>a]:touch:size-11">
            <ResponsiveToolbar
              label="Dashboard actions"
              moreLabel="More dashboard actions"
              size="field"
              tight
              className="min-w-0 flex-1 justify-end"
              actions={[
                {
                  id: 'refresh',
                  label: source.loading
                    ? 'Reading…'
                    : fetched
                      ? `${fetched.via === 'live' ? 'Live' : 'Snapshot'} · ${fetched.loaded.toLocaleTimeString('en-CA', { hour: '2-digit', minute: '2-digit' })}`
                      : 'Retry',
                  icon: RefreshCw,
                  variant: 'ghost',
                  iconOrder: 2,
                  menuOrder: 6,
                  disabled: source.loading,
                  title: fetched
                    ? `Read ${localHour(fetched.loaded.getTime())}. Refreshes every 10 minutes.`
                    : 'Refresh',
                  ariaLabel: 'Refresh readings',
                  onSelect: refresh,
                },
                { id: 'reset', label: 'Reset', icon: RotateCcw, iconOrder: 4, menuOrder: 8, onSelect: reset },
                {
                  id: 'info',
                  label: 'Health messages',
                  icon: Info,
                  iconOrder: 1,
                  menuOrder: 5,
                  onSelect: () => setInfoOpen(true),
                },
                {
                  id: 'csv',
                  label: 'CSV',
                  icon: Download,
                  iconOrder: 3,
                  menuOrder: 7,
                  disabled: !shownRecords.length,
                  title: 'Download the rows in view',
                  onSelect: () =>
                    downloadText(recordsCsv(view, shownRecords), `bc-air-${view.id}.csv`, 'text/csv;charset=utf-8'),
                },
              ]}
            />
            <FullscreenButton
              compact
              title="dashboard"
              fullscreen={fullscreen}
              onClick={() => {
                setContainer(fullscreen ? null : ref.current)
                toggle()
              }}
            />
            <Button variant="ghost" size="icon-field" asChild>
              <Link to="/dev/gov" aria-label="Back to the government map catalog" title="Government map catalog">
                <ArrowLeft className="size-4" aria-hidden="true" />
              </Link>
            </Button>
          </div>
        </DashboardToolbar>
        <HealthMessages container={container} open={infoOpen} onOpenChange={setInfoOpen} />
        {view.kind === 'aqhi' && (
          <div className="border-t px-3 py-2">
            <SegmentedControl
              size="sm"
              className="max-w-full flex-wrap"
              fullWidth={false}
              label="AQHI period"
              value={period}
              onChange={setPeriod}
              options={PERIODS.map((p) => ({
                value: p,
                label: p === 'now' ? 'Observed' : `Max ${forecastLabels[Number(p)] ?? ''}`.trim(),
              }))}
            />
          </div>
        )}
      </header>
      {snapshot && (
        <InlineAlert tone="warning" title="Showing the bundled snapshot">
          The live station feed could not be read ({snapshot.liveError}). These readings are from the copy published
          with PGMaps and may be months old: check each station&apos;s time.
          <Button className="ml-2" size="sm" variant="outline" onClick={refresh}>
            Retry
          </Button>
        </InlineAlert>
      )}
      {alerts.length > 0 && (
        <InlineAlert tone="error" title="Some air quality feeds could not load">
          {alerts.join(' ')}
          <Button className="ml-2" size="sm" variant="outline" onClick={refresh}>
            Retry
          </Button>
        </InlineAlert>
      )}
      <ResizableSplit
        className="lg:min-h-[404px] lg:flex-1"
        direction="row"
        splitQuery={desktopQuery}
        storageKey="gov-air-dashboard"
        panes={[
          ...(desktop ? [listPane, mapPane] : [mapPane, listPane]),
          { id: 'air-side', label: 'details', size: 30, min: 320, stackedHeight: 'auto', content: side },
        ]}
      />
      {table.layout.bottomPane && (
        <div className="max-h-[55%] shrink-0 overflow-hidden" style={{ height: table.layout.bottomPaneHeight }}>
          {table.layout.bottomPane}
        </div>
      )}
    </div>
  )
}

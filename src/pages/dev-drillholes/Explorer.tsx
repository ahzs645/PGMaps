import { lazy, Suspense, useEffect, useMemo, useState, type ReactNode } from 'react'
import { useSearchParams } from 'react-router-dom'
import { Drill, FileText, Mountain } from 'lucide-react'
import { numberColumn, textColumn } from '@/components/map/tableColumns'
import {
  DASHBOARD_QUERY,
  DashboardActions,
  DashboardLayoutPicker,
  DashboardPanel,
  DashboardWorkspace,
  TabbedDashboard,
  useDashboardLayout,
} from '@/components/ui/dashboard-workspace'
import { FieldLayer } from '@/components/raster-data/FieldLayer'
import { Map, MapControls, MapMarker, MapScaleBar, MarkerContent, useMap } from '@/components/ui/map'
import { useFlyToSelection } from '@/components/ui/map-fly-to'
import { MapPaneLegend } from '@/components/ui/map-key'
import { MapCircleLayer } from '@/components/ui/map-layers'
import { SearchInput, ToggleChip } from '@/components/ui/map-panels'
import { mapTooltipHtml } from '@/components/ui/map-tooltip-card'
import { Button } from '@/components/ui/button'
import { StyledSelect } from '@/components/ui/styled-select'
import { TabBar } from '@/components/ui/tab-bar'
import { TilePane } from '@/components/ui/tiled-workspace'
import { readingAt } from '@/lib/rasterSources/stretch'
import type { LonLatBounds } from '@/lib/rasterSources/window'
import { useMediaQuery } from '@/hooks/useMediaQuery'
import { useSetUrlParams } from '@/hooks/useUrlState'
import { formatGrade, NOT_ASSAYED, NOT_DETECTED } from '@/lib/drillholes/grades'
import type { DrillholePackage } from '@/lib/drillholes/package'
import { METALS, type Site, type View } from '@/lib/drillholes/sites'
import { highestByHole } from '@/lib/drillholes/summary'
import { useTheme } from '@/lib/theme/ThemeProvider'
import { cn } from '@/lib/utils'
import { BcerTable } from '../dev-bcer/WellTable'
import { DepthLog } from './DepthLog'
import { GeophysicsButton, useGeophysics } from './Geophysics'
import { HoleBar } from './HoleBar'
import { gradeColor, gradeLegend, NO_RESULT, type Theme } from './paints'
import { ReportCharts } from './ReportCharts'
import { ValidationDialog, type Inspection } from './ValidationDialog'
import { Underground } from './Underground'
import { useHoles } from './useHoles'
import { arrange, WORKSPACE } from './workspace'

const ReportDialog = lazy(() => import('./report/ReportDialog'))

const TITLE = 'BC drillhole explorer'
const VIEWS = [
  { value: 'holes', label: 'Drillholes', icon: Drill },
  { value: 'reports', label: 'Not digitized yet', icon: FileText },
  { value: 'coal', label: 'Coal boreholes', icon: Mountain },
] as const

const PERIODS = [
  { value: '0', before: 1950, label: 'Before 1950', color: '#4338ca' },
  { value: '1950', before: 1980, label: '1950 to 1979', color: '#8b5cf6' },
  { value: '1980', before: 2000, label: '1980 to 1999', color: '#db2777' },
  { value: '2000', before: 2010, label: '2000 to 2009', color: '#f97316' },
  { value: '2010', before: Infinity, label: '2010 and later', color: '#eab308' },
] as const
const NO_YEAR = { value: 'none', label: 'No year given', color: '#94a3b8' } as const
const ALL_YEARS = 'all'

const CONTENTS = {
  both: { label: 'Geology and assays', color: '#db2777' },
  log: { label: 'Geology only', color: '#2563eb' },
  assays: { label: 'Assays only', color: '#f59e0b' },
  none: { label: 'Location only', color: '#94a3b8' },
} as const

const periodOf = ({ year }: Site) => (year === null ? NO_YEAR : PERIODS.find(({ before }) => year < before)!)
const contentsOf = ({ hasLog, hasAssay }: Site) =>
  CONTENTS[hasLog && hasAssay ? 'both' : hasLog ? 'log' : hasAssay ? 'assays' : 'none']

/** What colours the holes on the map: what the database has, or the highest sample of a metal. */
type Shade = 'contents' | number

const nameColumn = (label: string) => textColumn<Site>('name', label, (site) => site.name, { width: 140 })
const propertyColumn = (label: string) => textColumn<Site>('property', label, (site) => site.property, { width: 220 })
const reportColumn = textColumn<Site>('report', 'Report', (site) => site.report, { width: 110 })
const yearColumn = (label: string) =>
  numberColumn<Site>('year', label, (site) => site.year, { format: String, width: 110 })
const metresColumn = (label: string) => numberColumn<Site>('length', label, (site) => site.length, { width: 130 })
const COLUMNS = {
  holes: [
    nameColumn('Hole'),
    propertyColumn('Property'),
    metresColumn('Length (m)'),
    yearColumn('Drilled'),
    textColumn<Site>('contents', 'Data', (site) => contentsOf(site).label, { width: 170 }),
    reportColumn,
  ],
  reports: [
    reportColumn,
    propertyColumn('Property'),
    yearColumn('Year'),
    numberColumn<Site>('files', 'Data files', (site) => site.files, { width: 130 }),
  ],
  coal: [nameColumn('Borehole'), propertyColumn('Coal property'), yearColumn('Year'), metresColumn('Depth (m)')],
}

/** Dots grow as the map zooms in, so 14,000 of them stay apart from across the province. */
const DOT_RADIUS = ['interpolate', ['linear'], ['zoom'], 4, 2.6, 8, 4, 13, 7] as unknown as number

const whole = new Intl.NumberFormat('en-CA', { maximumFractionDigits: 0 })

type Highest = ReturnType<typeof highestByHole> | null

function richestLast(rows: readonly Site[], highest: Highest, metal: number) {
  const grade = ({ id }: Site) => highest?.get(id)?.[metal] ?? -1
  return [...rows].sort((a, b) => grade(a) - grade(b))
}

function shadeOf(highest: Highest, metal: number, theme: Theme, { id }: Site) {
  const grade = highest?.get(id)?.[metal] ?? null
  return grade === null ? NO_RESULT : gradeColor(metal, theme, grade)
}

function gradeName(highest: Highest, metal: number, { id }: Site) {
  const grade = highest?.get(id)?.[metal] ?? null
  return grade === null ? NOT_ASSAYED : formatGrade(metal, grade)
}

function SelectedMarker({ site }: { site: Site }) {
  useFlyToSelection({ longitude: site.lon, latitude: site.lat }, { mode: 'ease', zoom: 13, focusKey: site.id })
  return (
    <MapMarker longitude={site.lon} latitude={site.lat} anchor="center">
      <MarkerContent>
        <span className="block size-5 rounded-full border-2 border-white bg-rose-600 shadow-md" />
      </MarkerContent>
    </MapMarker>
  )
}

function GoTo({ bounds }: { bounds: LonLatBounds | null }) {
  const { map } = useMap()
  useEffect(() => {
    if (map && bounds) map.fitBounds(bounds, { padding: 24 })
  }, [map, bounds])
  return null
}

export function Explorer({
  data,
  sites,
  aside,
  bytes,
}: {
  bytes: Uint8Array
  data: DrillholePackage
  sites: readonly Site[]
  aside: ReactNode
}) {
  const [params] = useSearchParams()
  const setParams = useSetUrlParams()
  const view: View = VIEWS.find(({ value }) => value === params.get('view'))?.value ?? 'holes'
  const [inspection, setInspection] = useState<(Inspection & { report: string; revision: number }) | null>(null)
  const [reportOpen, setReportOpen] = useState(false)
  const [text, setText] = useState('')
  const [period, setPeriod] = useState<string>(ALL_YEARS)
  const [withData, setWithData] = useState(false)
  const layout = useDashboardLayout(WORKSPACE)
  const theme = useTheme().resolvedTheme === 'dark' ? 'dark' : 'light'
  const [shade, setShade] = useState<Shade>('contents')
  const metal = view === 'holes' && shade !== 'contents' ? shade : null
  // Reads every assay in the package, so only once a metal is asked for.
  const shading = shade !== 'contents'
  const highest = useMemo(() => (shading ? highestByHole(data) : null), [data, shading])

  const rows = useMemo(() => {
    const query = text.trim().toLowerCase()
    return sites.filter(
      (site) =>
        site.view === view &&
        (!query || `${site.name} ${site.property} ${site.report}`.toLowerCase().includes(query)) &&
        (period === ALL_YEARS || periodOf(site).value === period) &&
        (!withData || view === 'coal' || (view === 'holes' ? site.hasAssay : site.files > 0)),
    )
  }, [sites, view, text, period, withData])
  const points = useMemo<GeoJSON.FeatureCollection<GeoJSON.Point>>(
    () => ({
      type: 'FeatureCollection',
      // The richest last, on top of the holes round it.
      features: (metal === null ? rows : richestLast(rows, highest, metal)).map((site) => ({
        type: 'Feature',
        geometry: { type: 'Point', coordinates: [site.lon, site.lat] },
        properties: {
          id: site.id,
          color:
            metal === null
              ? (view === 'holes' ? contentsOf(site) : periodOf(site)).color
              : shadeOf(highest, metal, theme, site),
          grade: metal === null ? null : gradeName(highest, metal, site),
          name: site.name,
          property: site.property,
          year: site.year,
        },
      })),
    }),
    [rows, view, metal, highest, theme],
  )
  const source = useMemo(
    () => ({
      id: view,
      label: VIEWS.find(({ value }) => value === view)!.label,
      color: '#db2777',
      shape: 'point' as const,
      rows,
      columns:
        metal === null
          ? COLUMNS[view]
          : [
              COLUMNS[view][0],
              numberColumn<Site>(
                'highest',
                `Highest ${METALS[metal].label.toLowerCase()} (ppm)`,
                (site) => highest?.get(site.id)?.[metal] ?? null,
                { width: 190, format: (ppm) => (ppm === 0 ? NOT_DETECTED : String(ppm)) },
              ),
              ...COLUMNS[view].slice(1),
            ],
      getRowId: (site: Site) => site.id,
      status: 'ready' as const,
      emptyMessage: 'Nothing matches these filters.',
      exportFileName: `drillholes-${view}`,
    }),
    [view, rows, metal, highest],
  )
  const assayed = useMemo(() => sites.some((site) => site.hasAssay), [sites])
  const selected = sites.find((site) => site.id === params.get('hole') && site.view === view) ?? null
  const select = (id: string | null) => setParams({ hole: id })
  const {
    holes,
    hole,
    strata,
    findings,
    metal: read,
    paint,
    rocks,
    ground,
    onGround,
    chooseOnGround,
    mark,
    pointing,
    chooseMetal,
    choosePaint,
    pick,
  } = useHoles(data, sites, selected, select)
  const geophysics = useGeophysics()
  const field = geophysics.shown
  const readingUnder = (id: string): [string, string][] => {
    const site = field && rows.find((row) => row.id === id)
    const reading = site ? readingAt(field.field, site.lon, site.lat) : null
    return field && reading !== null
      ? [[field.source.label, `${whole.format(reading)} ${field.source.values?.unit ?? ''}`.trim()]]
      : []
  }
  const { columns, hidden, suffix } = arrange(layout.hidden, hole !== null, useMediaQuery(DASHBOARD_QUERY))
  const kilometres = rows.reduce((sum, site) => sum + (site.length ?? 0), 0) / 1000

  return (
    <TabbedDashboard
      title={TITLE}
      aside={aside}
      tabs={
        <TabBar
          value={view}
          options={VIEWS}
          onChange={(next) => {
            setWithData(false)
            setParams({ view: next === 'holes' ? null : next, hole: null })
          }}
          label={TITLE}
          idPrefix="drill"
          variant="underline"
          className="min-w-0 max-w-full flex-wrap border-b-0"
        />
      }
    >
      <DashboardPanel id={`drill-panel-${view}`} aria-labelledby={`drill-tab-${view}`}>
        <section aria-label="Browser" className="flex min-h-0 min-w-0 flex-1 flex-col gap-3">
          <ValidationDialog
            open={params.get('check') === '1'}
            bytes={bytes}
            onClose={() => setParams({ check: null })}
            onInspect={(choice) => {
              const example = sites.find((site) => site.id === choice.id)
              if (!example) return
              setText('')
              setPeriod(ALL_YEARS)
              setWithData(false)
              if (layout.hidden.includes('underground')) layout.select('hole')
              choosePaint({ rock: false, metal: choice.metal })
              setInspection((last) => ({ ...choice, report: example.report, revision: (last?.revision ?? 0) + 1 }))
              setParams({ check: null, view: null, hole: choice.id })
            }}
          />
          {reportOpen && hole && (
            <Suspense fallback={<p role="status">Opening report tools…</p>}>
              <ReportDialog
                key={hole.site.id}
                data={data}
                hole={hole}
                holes={holes}
                metal={read ?? metal}
                onClose={() => setReportOpen(false)}
              />
            </Suspense>
          )}
          <DashboardActions width={1080}>
            <p className="text-sm font-semibold tabular-nums">
              {whole.format(rows.length)} {view === 'reports' ? 'report' : 'hole'}
              {rows.length === 1 ? '' : 's'}
              {view !== 'reports' && (
                <span className="ml-2 text-xs font-normal text-muted-foreground">
                  {whole.format(kilometres)} km drilled
                </span>
              )}
            </p>
            {view === 'holes' && (
              <Button
                size="sm"
                onClick={() => setReportOpen(true)}
                disabled={!hole}
                title={hole ? 'Build a drillhole report and save figures' : 'Choose a hole first'}
              >
                <FileText /> Build report
              </Button>
            )}
            {assayed && (
              <Button size="sm" variant="outline" onClick={() => setParams({ check: '1' })}>
                Interpolation checks
              </Button>
            )}
            <DashboardLayoutPicker config={WORKSPACE} layout={layout} label="Explorer layout" />
          </DashboardActions>
          <div className="flex shrink-0 flex-wrap items-center gap-x-4 gap-y-2 rounded-xl border bg-card p-2">
            <div className="flex min-w-0 flex-wrap items-center gap-2">
              <SearchInput
                value={text}
                onChange={(event) => setText(event.target.value)}
                placeholder="Hole, property or report number"
                aria-label="Search"
                className="h-8 w-64 max-w-full rounded-md py-1 md:text-xs"
              />
              <StyledSelect
                aria-label="Years"
                value={period}
                onChange={(event) => setPeriod(event.target.value)}
                className="h-8 w-32 rounded-md border bg-background px-2 text-xs"
              >
                <option value={ALL_YEARS}>All years</option>
                {[...PERIODS, NO_YEAR].map(({ value, label }) => (
                  <option key={value} value={value}>
                    {label}
                  </option>
                ))}
              </StyledSelect>
              {view !== 'coal' && (
                <ToggleChip active={withData} onClick={() => setWithData(!withData)} className="h-8 rounded-md">
                  {view === 'holes' ? 'With assays' : 'With data files attached'}
                </ToggleChip>
              )}
            </div>
            {selected && (
              <HoleBar
                site={selected}
                holes={holes.length}
                findings={findings}
                onMark={(depth) => pick(selected.id, depth)}
                onClose={() => select(null)}
              />
            )}
          </div>
          <DashboardWorkspace
            columns={columns}
            layout={{ ...layout, hidden }}
            storageSuffix={suffix}
            contents={{
              map: (
                <TilePane
                  title="Map"
                  className="p-2"
                  heading={
                    view === 'holes' && (
                      <label className="flex min-w-0 items-center gap-2 pl-1 text-xs font-medium">
                        <span className={cn('shrink-0', selected && 'max-2xl:sr-only')}>Colour by</span>
                        <StyledSelect
                          aria-label="Colour the map by"
                          value={String(shade)}
                          onChange={(event) =>
                            setShade(event.target.value === 'contents' ? 'contents' : Number(event.target.value))
                          }
                          className="h-8 w-44 min-w-0 rounded-md border bg-background px-2 text-xs"
                        >
                          <option value="contents">Data recorded</option>
                          {METALS.map(({ label }, index) => (
                            <option key={label} value={String(index)}>
                              Highest {label.toLowerCase()}
                            </option>
                          ))}
                        </StyledSelect>
                      </label>
                    )
                  }
                  actions={<GeophysicsButton {...geophysics} />}
                >
                  {() => (
                    <div className="relative min-h-0 flex-1 overflow-hidden rounded-lg border">
                      <Map
                        center={[-125.8, 54.1]}
                        zoom={3.95}
                        controls={<MapControls position="top-right" showZoom showCompass={false} />}
                      >
                        <MapScaleBar position="bottom-left" />
                        <MapCircleLayer
                          data={points}
                          color={['get', 'color']}
                          radius={DOT_RADIUS}
                          strokeWidth={field ? 1.25 : 0.5}
                          opacity={0.85}
                          layerOrder={2}
                          selectedId={selected?.id ?? null}
                          onFeatureClick={(id) => select(String(id))}
                          hoverHtml={(properties) =>
                            mapTooltipHtml({
                              title: String(properties.name),
                              rows: [
                                ['Property', String(properties.property)],
                                ['Year', properties.year ? String(properties.year) : 'Not given'],
                                ...(properties.grade && metal !== null
                                  ? [
                                      [`Highest ${METALS[metal].label.toLowerCase()}`, String(properties.grade)] as [
                                        string,
                                        string,
                                      ],
                                    ]
                                  : []),
                                ...readingUnder(String(properties.id)),
                              ],
                            })
                          }
                        />
                        {selected && <SelectedMarker site={selected} />}
                        <GoTo bounds={geophysics.goTo} />
                        <FieldLayer id="drillhole-geophysics" shown={field} look={geophysics.look} layerOrder={1}>
                          {(scale) => (
                            <MapPaneLegend
                              legend={{
                                ...(metal !== null
                                  ? {
                                      title: `Highest ${METALS[metal].label.toLowerCase()} sample`,
                                      items: gradeLegend(metal, theme),
                                    }
                                  : view === 'holes'
                                    ? { title: 'Data in the database', items: Object.values(CONTENTS) }
                                    : { title: 'Year', items: [...PERIODS, NO_YEAR] }),
                                scale,
                              }}
                            />
                          )}
                        </FieldLayer>
                      </Map>
                    </div>
                  )}
                </TilePane>
              ),
              table: (
                <BcerTable
                  source={source}
                  selectedRowId={selected?.id ?? null}
                  onSelect={(site: Site) => select(site.id)}
                  className="min-h-0 flex-1 basis-0 rounded-xl bg-card"
                />
              ),
              underground: hole && (
                <Underground
                  key={hole.site.report + ':' + (inspection?.revision ?? 0)}
                  initial={inspection?.report === hole.site.report ? inspection : null}
                  holes={holes}
                  selected={hole.site.id}
                  paint={paint}
                  onPaint={choosePaint}
                  rocks={rocks}
                  ground={ground}
                  onGround={onGround}
                  onOnGround={chooseOnGround}
                  mark={mark}
                  pointing={pointing}
                  onPick={pick}
                  strata={strata}
                  sections={data.sections}
                />
              ),
              log: hole && (
                <DepthLog
                  hole={hole}
                  rocks={rocks}
                  pointing={pointing}
                  chosen={read}
                  onMetal={chooseMetal}
                  mark={mark?.depth ?? null}
                  onMark={(depth) => pick(hole.site.id, depth)}
                  matches={strata.matches?.get(hole.site.id) ?? null}
                />
              ),
              charts: hole && (
                <ReportCharts holes={holes} metal={read} onMetal={chooseMetal} selected={hole.site.id} onPick={pick} />
              ),
            }}
          />
        </section>
      </DashboardPanel>
    </TabbedDashboard>
  )
}

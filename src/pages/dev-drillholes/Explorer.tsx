import { useMemo, useState, type ReactNode } from 'react'
import { useSearchParams } from 'react-router-dom'
import { Drill, FileText, Mountain } from 'lucide-react'
import { numberColumn, textColumn } from '@/components/map/tableColumns'
import {
  DashboardActions,
  DashboardPanel,
  DashboardWorkspace,
  TabbedDashboard,
  useDashboardLayout,
} from '@/components/ui/dashboard-workspace'
import { Map, MapControls, MapMarker, MapScaleBar, MarkerContent } from '@/components/ui/map'
import { useFlyToSelection } from '@/components/ui/map-fly-to'
import { MapPaneLegend } from '@/components/ui/map-key'
import { MapCircleLayer } from '@/components/ui/map-layers'
import { SearchInput, ToggleChip } from '@/components/ui/map-panels'
import { mapTooltipHtml } from '@/components/ui/map-tooltip-card'
import { StyledSelect } from '@/components/ui/styled-select'
import { TabBar } from '@/components/ui/tab-bar'
import { TilePane, type TileColumnSpec, type TiledWorkspaceConfig } from '@/components/ui/tiled-workspace'
import { useSetUrlParams } from '@/hooks/useUrlState'
import type { DrillholePackage } from '@/lib/drillholes/package'
import type { Site, View } from '@/lib/drillholes/sites'
import { BcerTable } from '../dev-bcer/WellTable'
import { HoleRecord } from './HoleRecord'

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

type Pane = 'map' | 'table' | 'record'
const WORKSPACE: TiledWorkspaceConfig<Pane, 'both'> = {
  namespace: 'drillholes',
  defaultPreset: 'both',
  panes: [
    { id: 'map', label: 'Map' },
    { id: 'table', label: 'Table' },
  ],
  presets: [{ id: 'both', label: 'Map and table', hidden: [], thumbnail: ['row-span-2', 'row-span-2'] }],
}
const BROWSE = {
  id: 'browse',
  label: 'map and table',
  min: 320,
  panes: [
    { id: 'map', label: 'map', min: 180, size: 1.3, stackedHeight: 340 },
    { id: 'table', label: 'table', min: 160, stackedHeight: 440 },
  ],
} satisfies TileColumnSpec<Pane>
const RECORD = {
  id: 'record',
  label: 'record',
  min: 480,
  size: 1.7,
  panes: [{ id: 'record', label: 'record', stackedHeight: 'auto' }],
} satisfies TileColumnSpec<Pane>

const whole = new Intl.NumberFormat('en-CA', { maximumFractionDigits: 0 })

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

export function Explorer({ data, sites, aside }: { data: DrillholePackage; sites: readonly Site[]; aside: ReactNode }) {
  const [params] = useSearchParams()
  const setParams = useSetUrlParams()
  const view: View = VIEWS.find(({ value }) => value === params.get('view'))?.value ?? 'holes'
  const [text, setText] = useState('')
  const [period, setPeriod] = useState<string>(ALL_YEARS)
  const [withData, setWithData] = useState(false)
  const layout = useDashboardLayout(WORKSPACE)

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
      features: rows.map((site) => ({
        type: 'Feature',
        geometry: { type: 'Point', coordinates: [site.lon, site.lat] },
        properties: {
          id: site.id,
          color: (view === 'holes' ? contentsOf(site) : periodOf(site)).color,
          name: site.name,
          property: site.property,
          year: site.year,
        },
      })),
    }),
    [rows, view],
  )
  const source = useMemo(
    () => ({
      id: view,
      label: VIEWS.find(({ value }) => value === view)!.label,
      color: '#db2777',
      shape: 'point' as const,
      rows,
      columns: COLUMNS[view],
      getRowId: (site: Site) => site.id,
      status: 'ready' as const,
      emptyMessage: 'Nothing matches these filters.',
      exportFileName: `drillholes-${view}`,
    }),
    [view, rows],
  )
  const selected = sites.find((site) => site.id === params.get('hole') && site.view === view) ?? null
  const select = (id: string | null) => setParams({ hole: id })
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
          <DashboardActions width={520}>
            <p className="text-sm font-semibold tabular-nums">
              {whole.format(rows.length)} {view === 'reports' ? 'reports' : 'holes'}
              {view !== 'reports' && (
                <span className="ml-2 text-xs font-normal text-muted-foreground">
                  {whole.format(kilometres)} km drilled
                </span>
              )}
            </p>
          </DashboardActions>
          <div className="flex shrink-0 flex-wrap items-center gap-2 rounded-xl border bg-card p-2">
            <SearchInput
              value={text}
              onChange={(event) => setText(event.target.value)}
              placeholder="Hole, property or report number"
              aria-label="Search"
              className="h-8 w-80 max-w-full rounded-md py-1 md:text-xs"
            />
            <StyledSelect
              aria-label="Years"
              value={period}
              onChange={(event) => setPeriod(event.target.value)}
              className="h-8 w-40 rounded-md border bg-background px-2 text-xs"
            >
              <option value={ALL_YEARS}>All years</option>
              {[...PERIODS, NO_YEAR].map(({ value, label }) => (
                <option key={value} value={value}>
                  {label}
                </option>
              ))}
            </StyledSelect>
            {view !== 'coal' && (
              <ToggleChip active={withData} onClick={() => setWithData(!withData)}>
                {view === 'holes' ? 'With assays' : 'With data files attached'}
              </ToggleChip>
            )}
          </div>
          <DashboardWorkspace
            columns={selected ? [BROWSE, RECORD] : [{ ...BROWSE, direction: 'row' }, RECORD]}
            layout={layout}
            alsoHidden={selected ? [] : ['record']}
            storageSuffix={selected ? ':record' : ''}
            contents={{
              map: (
                <TilePane title="Map" className="p-2">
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
                          strokeWidth={0.5}
                          opacity={0.85}
                          selectedId={selected?.id ?? null}
                          onFeatureClick={(id) => select(String(id))}
                          hoverHtml={(properties) =>
                            mapTooltipHtml({
                              title: String(properties.name),
                              rows: [
                                ['Property', String(properties.property)],
                                ['Year', properties.year ? String(properties.year) : 'Not given'],
                              ],
                            })
                          }
                        />
                        {selected && <SelectedMarker site={selected} />}
                        <MapPaneLegend
                          legend={
                            view === 'holes'
                              ? { title: 'Data in the database', items: Object.values(CONTENTS) }
                              : { title: 'Year', items: [...PERIODS, NO_YEAR] }
                          }
                        />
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
              record: selected && (
                <HoleRecord data={data} site={selected} sites={sites} onSelect={select} onClose={() => select(null)} />
              ),
            }}
          />
        </section>
      </DashboardPanel>
    </TabbedDashboard>
  )
}

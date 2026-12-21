import { ForestryBackLink } from '@/components/dev/ForestryBackLink'
import { ResponsiveToolbar } from '@/components/ui/responsive-toolbar'
import { useMemo, useState } from 'react'
import { useDocumentTitle } from '@/hooks/useDocumentTitle'
import { ToolState } from '@/lib/state/web/ToolState'
import { MapTableBridge, useMapTable, defineTableSource } from '@/components/map/useMapTable'
import { numberColumn, textColumn, dateColumn } from '@/components/map/tableColumns'
import {
  FileText,
  Download,
  PanelLeftClose,
  PanelLeftOpen,
  RefreshCw,
  RotateCcw,
  SlidersHorizontal,
  X,
} from 'lucide-react'
import { DashboardToolbar } from '@pgmaps/geo-toolkit/ui'
import { type BBox } from '@pgmaps/geo-toolkit/calculations'
import { Button } from '@/components/ui/button'
import { FullscreenButton, FullscreenPanel, useElementFullscreen } from '@/components/ui/fullscreen-panel'
import { InlineAlert, SearchInput } from '@/components/ui/map-panels'
import { ListState, ResultRow } from '@/components/ui/result-list'
import { VirtualResultList } from '@/components/ui/virtual-result-list'
import { StatGroup } from '@/components/ui/stat-group'
import { ResizableSplit } from '@/components/ui/resizable-split'
import { useMediaQuery } from '@/hooks/useMediaQuery'
import { downloadText } from '@/lib/download'
import { useMyDefaults } from '@/lib/forestry/myDefaults/web'
import { SalesFilters } from './dev-bcts-sales/Filters'
import { SalesMap, type CameraTarget } from './dev-bcts-sales/SalesMap'
import { QuarterChart } from './dev-bcts-sales/Charts'
import { Schedules } from './dev-bcts-sales/Schedules'
import { useSchedule } from './dev-bcts-sales/useSchedule'
import {
  blockCsv,
  blockName,
  byPeriod,
  filterBlocks,
  initialFilters,
  inView,
  missing,
  number,
  periodKey,
  quarterColor,
  totals,
  type Block,
  type Area,
  type Filters,
} from './dev-bcts-sales/data'

const desktopQuery = '(min-width: 1024px)'

const blockColumns = [
  textColumn<Block>('licence', 'Licence', (b) => b.properties.LICENCE_ID),
  textColumn<Block>('block', 'Block', (b) => b.properties.BLOCK_ID),
  textColumn<Block>('office', 'Business area', (b) => b.properties.DIVI_SHORT_CODE),
  textColumn<Block>('period', 'Fiscal quarter', (b) => periodKey(b.properties)),
  dateColumn<Block>('auction', 'Scheduled auction', (b) => b.properties.AUCTION_DATE),
  textColumn<Block>('team', 'Field team', (b) => b.properties.FIELD_TEAM),
  textColumn<Block>('location', 'Location', (b) => b.properties.GEOGRAPHIC_LOCATION),
  numberColumn<Block>('volume', 'Volume (m³)', (b) => b.properties.BLOCK_VOLUME),
  numberColumn<Block>('area', 'Merchantable area (ha)', (b) => b.properties.BLAL_MERCH_HA_AREA),
]
const rowId = ({ properties: p }: Block) => [p.DIVI_SHORT_CODE, p.LICENCE_ID, p.BLOCK_ID].join('/')

export default function DevBctsSales() {
  return (
    <ToolState>
      <SalesDashboard />
    </ToolState>
  )
}

function SalesDashboard() {
  useDocumentTitle('BCTS provincial sales schedule · PGMaps')
  const { ref, fullscreen, toggle } = useElementFullscreen<HTMLDivElement>()
  const desktop = useMediaQuery(desktopQuery)
  const [filtersOpen, setFiltersOpen] = useState(false)
  const [infoOpen, setInfoOpen] = useState(false)
  const [container, setContainer] = useState<HTMLElement | null>(null)
  const { sales, offices, areas, refresh } = useSchedule()
  const [filters, setFilters] = useState(initialFilters)
  const [period, setPeriod] = useState('')
  const [selection, setSelection] = useState<Block | Area | null>(null)
  const [bounds, setBounds] = useState<BBox | null>(null)
  const [follow, setFollow] = useState(true)
  const [collapsed, setCollapsed] = useState(false)
  const [target, setTarget] = useState<CameraTarget | null>(null)
  const blocks = useMemo(
    () =>
      [...sales.rows].sort(
        ({ properties: a }, { properties: b }) =>
          a.DIVI_SHORT_CODE.localeCompare(b.DIVI_SHORT_CODE) ||
          (a.LICENCE_ID ?? '').localeCompare(b.LICENCE_ID ?? '') ||
          a.BLOCK_ID.localeCompare(b.BLOCK_ID),
      ),
    [sales.rows],
  )
  // Opens on a person's own operating area, once its shape is in.
  const { area: home } = useMyDefaults()
  const initialTarget = useMemo(() => {
    const own =
      home?.kind === 'bcts' &&
      areas.rows.find(
        ({ properties: p }) => p.OPERATING_AREA_NAME === home.name && p.TIMBER_SALES_OFFICE_NAME === home.office,
      )
    return { items: own ? [own] : blocks }
  }, [blocks, areas.rows, home])
  const scope = useMemo(() => filterBlocks(blocks, filters), [blocks, filters])
  const visible = useMemo(() => (follow ? inView(scope, bounds) : scope), [scope, bounds, follow])
  const periods = useMemo(() => byPeriod(visible), [visible])
  const filtered = useMemo(
    () => (period ? scope.filter((b) => periodKey(b.properties) === period) : scope),
    [period, scope],
  )
  const rows = useMemo(
    () => (period ? visible.filter((b) => periodKey(b.properties) === period) : visible),
    [period, visible],
  )
  const stats = totals(rows)
  const loading = sales.loading || areas.loading || offices.loading
  const failed = [
    ['Sales', sales],
    ['Business areas', offices],
    ['Operating areas', areas],
  ] as const
  const errors = failed.flatMap(([name, state]) =>
    state.error && !state.loading
      ? [`${name} — ${state.error}${state.loaded ? ' Showing previous results.' : ''}`]
      : [],
  )
  const changePeriod = (next: string) => {
    setPeriod(next)
    setSelection(null)
  }
  const reset = () => {
    setFilters(initialFilters)
    changePeriod('')
    setFollow(true)
    setTarget({ items: blocks })
  }
  function update(change: Partial<Filters>) {
    const next = { ...filters, ...change }
    // A changed parent filter can remove the selected licence from the dropdown.
    const clearLicence =
      !!next.licence &&
      (change.fiscal !== undefined || !!change.categories || !!change.quarters) &&
      !filterBlocks(blocks, { ...next, search: '' }).length
    if (clearLicence) next.licence = ''
    setFilters(next)
    setSelection(null)
    if (change.search === undefined) setPeriod('')
    if (change.area !== undefined || change.office !== undefined || change.licence !== undefined || clearLicence) {
      const office = offices.rows.find((o) => o.properties.BUSINESS_AREA_DIVISION_CODE === next.office)
      const area = areas.rows.find((a) => String(a.properties.OBJECTID) === next.area)
      if (change.area) setFollow(true)
      if (change.licence) setTarget({ items: filterBlocks(blocks, { ...next, search: '' }) })
      else if (area) setTarget({ items: [area] })
      else if (office) setTarget({ items: [office] })
      else setTarget({ items: filterBlocks(blocks, next) })
    }
  }

  const chartProps = { periods, selected: period, onChange: changePeriod, loading: sales.loading }
  const charts = (
    <ResizableSplit
      direction="column"
      splitQuery={desktopQuery}
      className="flex-1"
      storageKey="bcts-charts"
      panes={[
        { id: 'licences', label: 'counts', min: 194, stackedHeight: 260, content: <QuarterChart {...chartProps} /> },
        {
          id: 'volume',
          label: 'volume',
          min: 194,
          stackedHeight: 260,
          content: <QuarterChart volume {...chartProps} />,
        },
      ]}
    />
  )
  const chooseBlock = (block: Block) => {
    setSelection(block)
    setTarget({ items: [block] })
    if (!desktop) document.getElementById('pane-sales-map')?.scrollIntoView({ block: 'center' })
  }
  const sources = useMemo(
    () => [
      defineTableSource<Block>({
        id: 'blocks',
        label: 'Scheduled blocks',
        rows,
        columns: blockColumns,
        getRowId: rowId,
        getRowBounds: (b) => b.bbox,
        getRowCenter: (b) => b.anchor,
      }),
    ],
    [rows],
  )
  const table = useMapTable({
    sources,
    inlineButton: true,
    url: false,
    selectedRowId: selection && 'BLOCK_ID' in selection.properties ? rowId(selection as Block) : null,
    onSelectRow: chooseBlock,
    flyOnSelect: false,
    buttonSize: 'field',
  })
  const salesMap = (
    <SalesMap
      tableAction={table.action}
      tableBridge={<MapTableBridge table={table} />}
      deferResize={table.deferResize}
      blocks={blocks}
      filtered={filtered}
      offices={offices.rows}
      areas={areas.rows}
      office={filters.office}
      area={filters.area}
      selected={selection}
      select={setSelection}
      target={target ?? initialTarget}
      onBounds={setBounds}
    />
  )
  const list = (
    <FullscreenPanel
      compact
      title="Filtered blocks"
      className="flex min-h-0 flex-1 flex-col px-0 pb-0 pt-2 [&>div:first-child]:px-3"
      actions={
        <label className="flex items-center gap-1.5 text-xs text-muted-foreground">
          <input type="checkbox" checked={follow} onChange={(e) => setFollow(e.target.checked)} />
          Map extent
        </label>
      }
    >
      {() => (
        <>
          <StatGroup
            className="border-y bg-muted/40 px-2 py-2"
            items={[
              { label: 'Blocks', value: number(stats.blocks), loading: sales.loading },
              { label: 'Licences', value: number(stats.licences), loading: sales.loading },
              {
                label: 'Volume (m³)',
                value: number(stats.volume != null && stats.volume >= 100000 ? Math.round(stats.volume) : stats.volume),
                loading: sales.loading,
              },
            ]}
          />
          <div className="border-b p-2">
            <SearchInput
              icon
              aria-label="Search blocks"
              className="h-9"
              value={filters.search}
              placeholder="Licence, block, team or place…"
              onChange={(e) => update({ search: e.target.value })}
              onClear={() => update({ search: '' })}
            />
          </div>
          <div className="min-h-0 flex-1 overflow-y-auto rounded-b-xl" data-map-sidebar-scroll="true">
            <ListState
              loading={!sales.loaded && sales.loading}
              loadingLabel="Loading sales…"
              empty={!rows.length}
              emptyLabel={sales.error && !sales.loaded ? 'Sales data unavailable.' : 'No blocks match this view.'}
              onReset={reset}
              resetLabel="Reset dashboard"
            >
              <VirtualResultList
                items={rows}
                label="Filtered sale blocks"
                getKey={(b) => String(b.properties.OBJECTID)}
                estimateSize={78}
              >
                {(block) => {
                  const p = block.properties
                  return (
                    <ResultRow
                      title={blockName(p)}
                      selected={block === selection}
                      accent="teal"
                      dotColor={quarterColor(p.AUCTION_QUARTER ?? missing)}
                      subtitle={[p.DIVI_SHORT_CODE, p.FIELD_TEAM, p.GEOGRAPHIC_LOCATION].filter(Boolean).join(' · ')}
                      meta={`FY ${periodKey(p)} · ${number(p.BLOCK_VOLUME)} m³`}
                      onClick={() => chooseBlock(block)}
                    />
                  )
                }}
              </VirtualResultList>
            </ListState>
          </div>
        </>
      )}
    </FullscreenPanel>
  )
  const mapPane = { id: 'sales-map', label: 'map', content: salesMap, size: 46, min: 300, stackedHeight: 460 }
  const listPane = {
    id: 'blocks',
    label: 'block list',
    content: list,
    size: 26,
    min: 260,
    stackedHeight: 405,
    hidden: collapsed,
  }
  return (
    <div
      ref={ref}
      data-fullscreen={fullscreen || undefined}
      className="flex min-h-full flex-col gap-3 bg-muted/40 pgmaps-toolbar-inset pb-3 pt-[var(--pgmaps-toolbar-top)] md:pt-3 lg:h-full lg:min-h-[660px] [&[data-fullscreen]]:fixed [&[data-fullscreen]]:inset-0 [&[data-fullscreen]]:bg-background [&[data-fullscreen]]:z-[1400] [&[data-fullscreen]]:h-dvh [&[data-fullscreen]]:min-h-0 [&[data-fullscreen]]:overflow-y-auto [&[data-fullscreen]]:pt-3"
    >
      <header className="shrink-0 rounded-xl border bg-card">
        <DashboardToolbar
          title="BCTS provincial sales schedule"
          className="p-2 pl-3 [&>h1]:text-lg [&>div]:min-w-0 [&[data-inline=false]>div]:w-full [&[data-inline=true]>div]:w-[77%] max-sm:[&>div]:gap-1"
          inlineAt={960}
        >
          {period && (
            <Button
              size="field"
              variant="secondary"
              className="gap-1"
              aria-label="Clear chart filter"
              title="Clear chart filter"
              onClick={() => changePeriod('')}
            >
              FY {period}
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
                  label: loading
                    ? 'Loading…'
                    : sales.loaded
                      ? `BCGW · ${sales.loaded.toLocaleTimeString('en-CA', { hour: '2-digit', minute: '2-digit' })}`
                      : 'Retry',
                  icon: RefreshCw,
                  variant: 'ghost',
                  iconOrder: 2,
                  menuOrder: 6,
                  disabled: loading,
                  title: 'Refresh from BC Geographic Warehouse',
                  ariaLabel: 'Refresh sales data',
                  onSelect: () => {
                    setSelection(null)
                    refresh()
                  },
                },
                { id: 'reset', label: 'Reset', icon: RotateCcw, iconOrder: 4, menuOrder: 8, onSelect: reset },
                {
                  id: 'info',
                  label: 'Schedules & info',
                  icon: FileText,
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
                  disabled: !rows.length,
                  title: 'Download filtered blocks',
                  onSelect: () => downloadText(blockCsv(rows), 'bcts-sales.csv', 'text/csv;charset=utf-8'),
                },
                {
                  id: 'blocks',
                  label: collapsed ? 'Show blocks' : 'Hide blocks',
                  icon: collapsed ? PanelLeftOpen : PanelLeftClose,
                  expanded: !collapsed,
                  iconOnly: true,
                  onSelect: () => setCollapsed(!collapsed),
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
            <ForestryBackLink />
          </div>
        </DashboardToolbar>
        <Schedules container={container} open={infoOpen} onOpenChange={setInfoOpen} />
        <Button
          variant="secondary"
          size="sm"
          aria-expanded={filtersOpen}
          onClick={() => setFiltersOpen(!filtersOpen)}
          className="mx-3 mb-2 flex w-[calc(100%-1.5rem)] items-center gap-2 lg:hidden"
        >
          <SlidersHorizontal className="size-4" />
          {filtersOpen ? 'Hide filters' : 'Filters'}
          {!filtersOpen && (
            <span className="truncate text-xs text-muted-foreground">
              {[
                filters.office,
                filters.area &&
                  areas.rows.find((a) => String(a.properties.OBJECTID) === filters.area)?.properties
                    .OPERATING_AREA_NAME,
                filters.licence,
                filters.fiscal,
                ...filters.categories,
                ...filters.quarters,
              ]
                .filter(Boolean)
                .join(' · ')}
            </span>
          )}
        </Button>
        {(desktop || filtersOpen) && (
          <SalesFilters
            container={container}
            value={filters}
            onChange={update}
            areas={areas.rows}
            offices={offices.rows}
            blocks={blocks}
          />
        )}
      </header>
      {errors.length > 0 && (
        <InlineAlert tone="error" title="Some BCGW layers could not load">
          {errors.join(' ')}
          <Button className="ml-2" size="sm" variant="outline" onClick={() => refresh()}>
            Retry
          </Button>
        </InlineAlert>
      )}
      <ResizableSplit
        className="lg:min-h-[404px] lg:flex-1"
        direction="row"
        splitQuery={desktopQuery}
        storageKey={collapsed ? 'bcts-compact' : 'bcts-dashboard'}
        panes={[
          ...(desktop ? [listPane, mapPane] : [mapPane, listPane]),
          { id: 'charts', label: 'quarterly charts', size: 28, min: 306, stackedHeight: 'auto', content: charts },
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

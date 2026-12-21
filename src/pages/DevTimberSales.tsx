import { useMemo, useState } from 'react'
import { ArrowLeft, FileText, Layers, RefreshCw, Trees } from 'lucide-react'
import { useSearchParams } from 'react-router-dom'
import { ForestryBackLink } from '@/components/dev/ForestryBackLink'
import { useDocumentTitle } from '@/hooks/useDocumentTitle'
import { MAP_SIDEBAR_CLASS, MapSectionLayout } from '@/components/layout/MapSectionLayout'
import { dateColumn, numberColumn, textColumn } from '@/components/map/tableColumns'
import { defineTableSource, MapTableBridge, useMapTable } from '@/components/map/useMapTable'
import { Button } from '@/components/ui/button'
import { SelectField } from '@/components/ui/form-field'
import { Map as BaseMap, MapControls } from '@/components/ui/map'
import { BC_CENTER } from '@/components/ui/map-styles'
import {
  CollapsibleSection,
  InlineAlert,
  KeyValueRows,
  MapSidebarShell,
  SearchInput,
  SidebarSection,
} from '@/components/ui/map-panels'
import { ListHeader, ListState, ResultRow } from '@/components/ui/result-list'
import { StatGroup } from '@/components/ui/stat-group'
import { ExternalLink, TextButton } from '@/components/ui/text-button'
import { ToggleRow } from '@/components/ui/toggle-row'
import { VirtualResultList } from '@/components/ui/virtual-result-list'
import { useFetchData } from '@/hooks/useFetchData'
import { formatNumber } from '@/lib/format'
import { TIMBER_SALE_LICENCES } from './forestryLinks'
import { AuctionResults } from './timber-sales/AuctionResults'
import { PlanSaleBlock } from './timber-sales/PlanSaleBlock'
import { SaleLayers } from './timber-sales/SaleLayers'
import type { Auction } from './timber-sales/auction'
import {
  authorityUrl,
  businessAreas,
  filterSales,
  licenceId,
  parseAuthorities,
  parseSchedule,
  quantity,
  quarterColors,
  saleDate,
  scheduleUrl,
  type Authority,
  type Block,
  type Sale,
} from './timber-sales/data'

const noAuthorities: Authority[] = []
const noSales: Sale[] = []
const saleColumns = [
  textColumn<Sale>('licence', 'Licence', (sale) => sale.id),
  textColumn<Sale>('location', 'Location', (sale) => sale.location),
  textColumn<Sale>('area', 'Business area', (sale) => businessAreas[sale.area] ?? sale.area),
  dateColumn<Sale>('date', 'Scheduled auction', (sale) => sale.date),
  textColumn<Sale>('period', 'Fiscal quarter', (sale) => sale.period),
  numberColumn<Sale>('blocks', 'Blocks', (sale) => sale.blocks.length),
  numberColumn<Sale>('volume', 'Scheduled volume (m³)', (sale) => sale.volume),
  numberColumn<Sale>('areaHa', 'Merchantable area (ha)', (sale) => sale.hectares),
]

function ScheduleDetails({ sale, block, onBlock }: { sale: Sale; block?: Block; onBlock: (id: string) => void }) {
  return (
    <>
      <SidebarSection
        title="Sales schedule"
        icon={Trees}
        subtitle={[sale.team, businessAreas[sale.area], sale.area].filter(Boolean).join(' · ')}
      >
        <StatGroup
          variant="tiles"
          size="sm"
          columns={2}
          items={[
            { label: 'Scheduled volume', value: quantity(sale.volume, 'm³') },
            { label: 'Merchantable area', value: quantity(sale.hectares, 'ha') },
          ]}
        />
        <KeyValueRows
          className="mt-3"
          rows={[
            { label: 'Scheduled auction', value: saleDate(sale.date) },
            { label: 'Fiscal quarter', value: sale.period },
            { label: 'Schedule status code', value: sale.status || 'Unreported' },
            { label: 'Licence category', value: sale.category || 'Unreported' },
            { label: 'Certification', value: sale.certification || 'Unreported' },
          ]}
        />
      </SidebarSection>
      <SidebarSection title="Scheduled blocks" icon={Layers}>
        <SelectField label="Zoom to block" value={block?.id ?? ''} onChange={(e) => onBlock(e.target.value)}>
          <option value="">All blocks ({sale.blocks.length})</option>
          {sale.blocks.map((b) => (
            <option key={b.id} value={b.id}>
              {b.id} · {quantity(b.volume, 'm³')}
            </option>
          ))}
        </SelectField>
        {(block ? [block] : sale.blocks).map((b) => (
          <div key={b.id} className="mt-3 space-y-1.5 border-t pt-2">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <TextButton onClick={() => onBlock(b.id)}>Block {b.id}</TextButton>
              <PlanSaleBlock licence={sale.id} block={b.id} geometry={b.geometry} />
            </div>
            <KeyValueRows
              variant="grid"
              rows={[
                { label: 'Volume', value: quantity(b.volume, 'm³') },
                { label: 'Merchantable area', value: quantity(b.hectares, 'ha') },
                { label: 'Species mix', value: b.species || 'Unreported' },
                { label: 'Silviculture', value: b.silviculture || 'Unreported' },
                { label: 'Yarding', value: b.yarding || 'Unreported' },
              ]}
            />
          </div>
        ))}
      </SidebarSection>
    </>
  )
}

function AuthorityDetails({ records, shown, toggle }: { records: Authority[]; shown: boolean; toggle: () => void }) {
  return (
    <>
      <ToggleRow active={shown} onClick={toggle} label="Show authority boundary" tone="rose" />
      {records.map((a) => (
        <KeyValueRows
          key={a.key}
          className="mt-3 border-t pt-3"
          rows={[
            { label: 'Recorded client', value: a.holder || 'Unreported' },
            { label: 'Status', value: a.status || 'Unreported' },
            { label: 'Issue date', value: saleDate(a.issued) },
            { label: 'Calculated expiry', value: saleDate(a.expires) },
            { label: 'District', value: a.district || 'Unreported' },
            { label: 'Office', value: a.office || 'Unreported' },
            { label: 'Location', value: a.location || 'Unreported' },
            { label: 'File type', value: a.type || a.code },
            { label: 'Timber mark', value: a.mark || 'Unreported' },
          ]}
        />
      ))}
    </>
  )
}

function Sources() {
  return (
    <CollapsibleSection
      label="Sources and coverage"
      contentClassName="space-y-2 text-xs leading-5 text-muted-foreground"
    >
      <p>
        DataBC publishes four fiscal quarters of scheduled blocks, updated quarterly. Dates and volumes can change. The
        schedule code alone does not confirm an award.
      </p>
      <p>
        Harvesting authorities are separate records matched by forest file number. Check the provincial auction report
        for the outcome and actual bid. Enter a full licence number, such as TA2004, to look beyond the schedule.
      </p>
      <div className="flex flex-wrap gap-3">
        <ExternalLink href="https://catalogue.data.gov.bc.ca/dataset/bcts-sales-schedule-public-access">
          BCTS schedule
        </ExternalLink>
        <ExternalLink href="https://catalogue.data.gov.bc.ca/dataset/forest-tenure-harvesting-authority-polygons">
          Harvesting authorities
        </ExternalLink>
        <ExternalLink href={TIMBER_SALE_LICENCES}>Bidding and registration</ExternalLink>
      </div>
    </CollapsibleSection>
  )
}

export default function DevTimberSales() {
  useDocumentTitle('BC Timber Sales · PGMaps')
  const [params, setParams] = useSearchParams()
  const id = licenceId(params.get('licence'))
  const [query, setQuery] = useState('')
  const [area, setArea] = useState('')
  const [period, setPeriod] = useState('')
  const [outline, setOutline] = useState<boolean | null>(null)
  const [pinned, setPinned] = useState<Record<string, Auction | undefined>>({})
  const schedule = useFetchData(scheduleUrl, { cache: false, transform: parseSchedule })
  const sales = schedule.data ?? noSales
  const selected = sales.find((sale) => sale.id === id)
  const block = selected?.blocks.find((b) => b.id === params.get('block'))
  const authority = useFetchData(id ? authorityUrl(id) : null, {
    cache: false,
    transform: (json) => (id ? parseAuthorities(json, id) : noAuthorities),
  })
  const records = authority.data ?? noAuthorities
  const visible = useMemo(() => filterSales(sales, query, area, period), [sales, query, area, period])
  const blockCount = visible.reduce((sum, sale) => sum + sale.blocks.length, 0)
  const mapped = useMemo(() => (selected && !visible.includes(selected) ? [selected] : visible), [visible, selected])
  const areas = useMemo(() => [...new Set(sales.map((s) => s.area))].sort(), [sales])
  const periods = useMemo(() => [...new Set(sales.map((s) => s.period))], [sales])
  const exact = licenceId(query)
  const outsideSchedule = exact && !sales.some((s) => s.id === exact)
  const showBoundary = outline ?? (!selected && !schedule.loading)
  function select(licence: string, blockId?: string) {
    if (licence !== id) setOutline(null)
    setParams({ licence, ...(blockId && { block: blockId }) }, { replace: !!id })
  }
  const sources = useMemo(
    () =>
      mapped.length
        ? [
            defineTableSource<Sale>({
              id: 'licences',
              label: 'Scheduled licences',
              rows: mapped,
              columns: saleColumns,
              getRowId: (sale) => sale.id,
              getRowBounds: (sale) => sale.bounds,
              getRowCenter: ({ bounds: [w, s, e, n] }) => [(w + e) / 2, (s + n) / 2],
            }),
          ]
        : [],
    [mapped],
  )
  const table = useMapTable({
    sources,
    selectedRowId: id,
    onSelectRow: (sale: Sale) => select(sale.id),
    flyOnSelect: false,
    url: false,
  })
  function reset() {
    setArea('')
    setPeriod('')
    setQuery('')
  }
  const subtitle = selected?.location || (id ? 'Timber sale licence' : 'Provincial sales schedule')
  return (
    <MapSectionLayout
      table={table}
      desktopSidebarWidth={400}
      mobileInitialSheetState="half"
      mobileSnapTo="half"
      mobileSnapKey={id ?? 'schedule'}
      showMobilePeek
      mobilePeekTitle={id ?? 'BC Timber Sales'}
      mobilePeekSubtitle={subtitle}
      sidebar={
        <MapSidebarShell
          key={id ?? 'schedule'}
          title={id ?? 'BC Timber Sales'}
          subtitle={subtitle}
          icon={FileText}
          density="compact"
          back={<ForestryBackLink />}
          className={MAP_SIDEBAR_CLASS}
          actions={
            id ? (
              <Button variant="outline" size="sm" onClick={() => setParams({}, { replace: true })}>
                <ArrowLeft />
                Sales
              </Button>
            ) : undefined
          }
        >
          {id && (
            <SidebarSection>
              <AuctionResults
                id={id}
                scheduled={selected?.date}
                auction={pinned[id]}
                onPin={(result) => setPinned((prev) => ({ ...prev, [id]: result }))}
              />
            </SidebarSection>
          )}
          {!id && (
            <SidebarSection className="space-y-3">
              <SearchInput
                icon
                aria-label="Find a timber sale"
                placeholder="Licence, location, team or block"
                value={query}
                onChange={(e) => setQuery(e.target.value)}
                onClear={() => setQuery('')}
              />
              <div className="grid grid-cols-2 gap-3">
                <SelectField label="Business area" value={area} onChange={(e) => setArea(e.target.value)}>
                  <option value="">All areas</option>
                  {areas.map((code) => (
                    <option key={code} value={code}>
                      {businessAreas[code] ?? code} ({code})
                    </option>
                  ))}
                </SelectField>
                <SelectField label="Fiscal quarter" value={period} onChange={(e) => setPeriod(e.target.value)}>
                  <option value="">All quarters</option>
                  {periods.map((value) => (
                    <option key={value}>{value}</option>
                  ))}
                </SelectField>
              </div>
              {outsideSchedule && !schedule.loading && (
                <Button variant="outline" size="sm" className="w-full" onClick={() => select(exact)}>
                  Look up {exact} outside the schedule
                </Button>
              )}
            </SidebarSection>
          )}
          {schedule.loading && <ListState loading loadingLabel="Loading provincial schedule…" />}
          {schedule.error && (
            <SidebarSection>
              <InlineAlert tone="error" title="Schedule unavailable">
                Check the DataBC connection or try again. You can still look up a six-character licence number.
              </InlineAlert>
              <TextButton className="mt-2" onClick={schedule.retry}>
                Retry schedule
              </TextButton>
            </SidebarSection>
          )}
          {id ? (
            <>
              {!selected && schedule.data && (
                <SidebarSection>
                  <InlineAlert>No blocks for this licence in the current four-quarter schedule.</InlineAlert>
                </SidebarSection>
              )}
              {selected && <ScheduleDetails sale={selected} block={block} onBlock={(blockId) => select(id, blockId)} />}
              <SidebarSection title="Harvesting authority" subtitle="Forest Tenure Administration">
                {authority.loading && <InlineAlert loading>Checking forest file {id}…</InlineAlert>}
                {authority.error && (
                  <InlineAlert tone="error">
                    Could not load this forest file. <TextButton onClick={authority.retry}>Retry authority</TextButton>
                  </InlineAlert>
                )}
                {authority.data && !records.length && (
                  <p className="text-xs text-muted-foreground">
                    No matching timber sale authority is published for {id}.
                  </p>
                )}
                {records.length > 0 && (
                  <AuthorityDetails records={records} shown={showBoundary} toggle={() => setOutline(!showBoundary)} />
                )}
              </SidebarSection>
              <Sources />
            </>
          ) : (
            <>
              <Sources />
              {schedule.data && (
                <>
                  <ListHeader
                    count={visible.length}
                    noun={['licence', 'licences']}
                    aside={
                      <div className="flex items-center gap-3">
                        {formatNumber(blockCount)} {blockCount === 1 ? 'block' : 'blocks'}
                        {(query || area || period) && <TextButton onClick={reset}>Reset</TextButton>}
                        <TextButton aria-label="Refresh schedule" tone="muted" onClick={schedule.retry}>
                          <RefreshCw className="size-3.5" />
                        </TextButton>
                      </div>
                    }
                  />
                  {!visible.length ? (
                    <ListState
                      empty
                      emptyLabel={
                        sales.length
                          ? 'No scheduled sales match these filters.'
                          : 'The province returned an empty schedule.'
                      }
                    />
                  ) : (
                    <VirtualResultList
                      items={visible}
                      label="Scheduled licences"
                      getKey={(sale) => sale.id}
                      estimateSize={82}
                    >
                      {(sale) => (
                        <ResultRow
                          title={sale.id + ' · ' + (sale.location || sale.team || sale.area)}
                          subtitle={[sale.area, sale.team, saleDate(sale.date)].filter(Boolean).join(' · ')}
                          meta={`${sale.period} · ${sale.blocks.length} ${sale.blocks.length === 1 ? 'block' : 'blocks'}${pinned[sale.id] ? ' · Result pinned' : ''}`}
                          dotColor={quarterColors[sale.quarter]}
                          trailing={quantity(sale.volume, 'm³')}
                          className="border-b"
                          onClick={() => select(sale.id)}
                        />
                      )}
                    </VirtualResultList>
                  )}
                </>
              )}
            </>
          )}
        </MapSidebarShell>
      }
    >
      <BaseMap
        center={BC_CENTER}
        zoom={4.6}
        deferResize={table.deferResize}
        controls={<MapControls position="top-right" showLocate showFullscreen />}
      >
        <MapTableBridge table={table} />
        <SaleLayers
          sales={mapped}
          selected={selected}
          block={block}
          authorities={showBoundary ? records : noAuthorities}
          onSelect={select}
        />
      </BaseMap>
    </MapSectionLayout>
  )
}

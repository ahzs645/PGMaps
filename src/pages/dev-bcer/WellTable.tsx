import { useMemo, type ReactNode } from 'react'
import { numberColumn, textColumn } from '@/components/map/tableColumns'
import { defineTableSource, useMapTable, useMapTableState, type MapTableSource } from '@/components/map/useMapTable'
import { cleanText, formatMonth, orientationLabel, wellTitle } from '@/lib/bcer/data'
import type { BcerWell } from '@/lib/bcer/types'
import { cn } from '@/lib/utils'
import type { BcerNav } from './nav'

/** A permanent, single-source table. Only the main Wells view owns the table and row URL parameters. */
export function BcerTable<Row>({
  source,
  selectedRowId,
  onSelect,
  linkRows = false,
  toolbarFilters,
  className,
}: {
  source: MapTableSource<Row>
  selectedRowId?: string | null
  onSelect: (row: Row) => void
  linkRows?: boolean
  toolbarFilters?: ReactNode
  className?: string
}) {
  const state = useMapTableState({ url: linkRows })
  const sources = useMemo(() => [defineTableSource(source)], [source])
  const table = useMapTable({
    sources,
    state: { ...state, activeId: source.id },
    selectedRowId,
    onSelectRow: onSelect,
    flyOnSelect: false,
    fill: true,
    toolbarFilters,
  })
  return (
    <section aria-label={source.label} className={cn('min-w-0 overflow-hidden rounded-lg border', className)}>
      {table.layout.bottomPane}
    </section>
  )
}

// Table search indexes both production columns for every well.
const gas = new Intl.NumberFormat('en-CA', { maximumFractionDigits: 0 })
const WELL_COLUMNS = [
  numberColumn<BcerWell>('waNum', 'WA number', (well) => well.waNum, { format: String, width: 146 }),
  textColumn<BcerWell>('name', 'Well', (well) => wellTitle(well), { width: 240 }),
  numberColumn<BcerWell>('gas3Yr', '3-yr gas (000 m³)', (well) => well.gasProd3Yr, {
    width: 176,
    format: gas.format,
  }),
  textColumn<BcerWell>('operator', 'Operator', (well) => cleanText(well.operator), { width: 220 }),
  textColumn<BcerWell>('orientation', 'Orientation', (well) => orientationLabel(well.orientation), { width: 148 }),
  textColumn<BcerWell>('area', 'Area', (well) => cleanText(well.areaDesc)),
  textColumn<BcerWell>('formation', 'Formation', (well) => cleanText(well.formDesc)),
  numberColumn<BcerWell>('gas5Yr', '5-yr gas (000 m³)', (well) => well.gasProd5Yr, {
    width: 176,
    format: gas.format,
  }),
  textColumn<BcerWell>('spud', 'Spud', (well) => formatMonth(well.spudMon), {
    width: 110,
    getSortValue: (well) => well.spudMon,
  }),
  textColumn<BcerWell>('firstProd', 'First production', (well) => formatMonth(well.firstProdMon), {
    width: 170,
    getSortValue: (well) => well.firstProdMon,
  }),
  textColumn<BcerWell>('uwi', 'UWI', (well) => (well.uwiList ?? []).join(', '), { defaultHidden: true, width: 220 }),
]

type WellRow = BcerWell & { score?: number }
const MATCH_COLUMNS = [
  WELL_COLUMNS[0],
  numberColumn<WellRow>('score', 'Match', (well) => well.score),
  ...WELL_COLUMNS.slice(1),
]

export function WellTable({
  wells,
  nav,
  label,
  fileName,
  selectedWa,
  linkRows,
  loading,
  error,
  toolbarFilters,
  className,
  fill = false,
}: {
  wells: WellRow[]
  nav: BcerNav
  label: string
  fileName: string
  selectedWa?: number | null
  linkRows?: boolean
  loading?: boolean
  error?: string | null
  toolbarFilters?: ReactNode
  className?: string
  /** Take the pane's height. */
  fill?: boolean
}) {
  const source = useMemo<MapTableSource<WellRow>>(
    () => ({
      id: 'wells',
      label,
      color: '#f97316',
      shape: 'point',
      rows: wells,
      columns: wells[0]?.score != null ? MATCH_COLUMNS : WELL_COLUMNS,
      getRowId: (well) => String(well.waNum),
      status: error ? 'error' : loading ? 'loading' : 'ready',
      emptyMessage: error ?? (wells.length ? undefined : 'No wells match these filters.'),
      exportFileName: fileName,
    }),
    [error, fileName, label, loading, wells],
  )
  return (
    <BcerTable
      source={source}
      linkRows={linkRows}
      toolbarFilters={toolbarFilters}
      selectedRowId={selectedWa == null ? null : String(selectedWa)}
      onSelect={(well) => nav.well(well.waNum)}
      className={cn(fill ? 'min-h-0 flex-1 basis-0' : 'h-80 lg:h-[380px]', className)}
    />
  )
}

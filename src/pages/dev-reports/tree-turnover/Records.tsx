import { useState } from 'react'
import { Download } from 'lucide-react'
import { Button } from '@/components/ui/button'
import { DisclosureCard } from '@/components/ui/disclosure'
import { DataTable, dataTableCsv, type DataTableColumn } from '@/components/ui/table-frame'
import { downloadText } from '@/lib/download'
import { formatNumber } from '@/lib/format'
import { type Analysis, type Interval, type Selection, zones } from './analysis'
import { annual, balance, count, temperature } from './display'

const yearRate = '%/yr'
const measures = [
  { key: 'mortality', label: 'Mortality', unit: yearRate, format: annual },
  { key: 'recruitment', label: 'Recruitment', unit: yearRate, format: annual },
  { key: 'turnover', label: 'Turnover', unit: yearRate, format: annual },
  { key: 'temperature', label: 'Temperature', unit: '°C', format: temperature },
  { key: 'balance', label: 'Water balance', unit: 'mm/yr', format: balance },
] as const

const intervalColumns: DataTableColumn<Interval>[] = [
  { key: 'unit', label: 'Unit', value: (r) => r.unit },
  { key: 'region', label: 'Region', value: (r) => r.region },
  { key: 'zone', label: 'BEC', value: (r) => r.zone },
  { key: 'forest', label: 'Forest type', value: (r) => r.forest },
  { key: 'start', label: 'Start', value: (r) => r.start, render: (r) => r.start },
  { key: 'end', label: 'End', value: (r) => r.end, render: (r) => r.end },
  { key: 'midpoint', label: 'Midpoint', value: (r) => r.midpoint, render: (r) => r.midpoint },
  ...measures.map(({ key, label, unit, format }) => ({
    key,
    label,
    unit,
    value: (r: Interval) => r[key],
    render: (r: Interval) => format(r[key]),
  })),
  { key: 'initial', label: 'Initial stems', value: (r) => r.initial },
  { key: 'survivors', label: 'Survivors', value: (r) => r.survivors },
  { key: 'final', label: 'Final stems', value: (r) => r.final },
  { key: 'deaths', label: 'Deaths', value: (r) => r.initial - r.survivors },
  { key: 'recruits', label: 'Recruits', value: (r) => r.final - r.survivors },
  { key: 'area', label: 'Area', unit: 'ha', value: (r) => r.area },
  { key: 'sites', label: 'Sites', value: (r) => r.sites },
  { key: 'basalArea', label: 'Initial basal area', unit: 'm²/ha', value: (r) => r.basalArea },
  { key: 'cell', label: 'CRU cell', value: (r) => r.cell, render: (r) => r.cell },
  { key: 'pest', label: 'Pest survey overlap', value: (r) => (r.pest ? 'Yes' : 'No') },
]

type ZoneRow = Analysis['byZone'][number]
const zoneColumns: DataTableColumn<ZoneRow>[] = [
  {
    key: 'zone',
    label: 'BEC zone',
    value: (r) => r.zone,
    render: (r) => (
      <span className="font-medium">
        {r.zone} · {zones[r.zone].name}
      </span>
    ),
  },
  { key: 'region', label: 'Region', value: (r) => zones[r.zone].region },
  { key: 'units', label: 'Units', value: (r) => r.units },
  { key: 'intervals', label: 'Intervals', value: (r) => r.intervals },
  ...measures.map(({ key, label, unit, format }) => ({
    key,
    label,
    unit,
    value: (r: ZoneRow) => r.measures[key],
    render: (r: ZoneRow) => format(r.measures[key]),
  })),
]

type RegionRow = Analysis['regional'][number]

export function DownloadRegions({ result, selection }: { result: Analysis; selection: Selection }) {
  const filename = ['bc-tree-turnover', selection.forest, selection.period, selection.basis, 'regions.csv'].join('-')
  const columns: DataTableColumn<RegionRow>[] = [
    { key: 'region', label: 'Region', value: (r) => r.region },
    { key: 'forest', label: 'Forest type', value: () => selection.forest },
    { key: 'period', label: 'Census midpoints', value: () => selection.period },
    { key: 'basis', label: 'Weighting', value: () => selection.basis },
    { key: 'sites', label: 'Sites', value: (r) => r.sites },
    { key: 'units', label: 'Units', value: (r) => r.units },
    { key: 'intervals', label: 'Intervals', value: (r) => r.intervals },
    { key: 'cells', label: 'Climate cells', value: (r) => r.cells },
    { key: 'firstSurvey', label: 'First survey year', value: (r) => r.firstSurvey },
    { key: 'lastSurvey', label: 'Last survey year', value: (r) => r.lastSurvey },
    ...measures.map(({ key, label, unit }) => ({
      key,
      label: 'Median ' + label.toLowerCase(),
      unit,
      value: (r: RegionRow) => r.measures?.[key],
    })),
  ]
  return (
    <Button
      variant="outline"
      size="sm"
      onClick={() => downloadText(dataTableCsv(result.regional, columns), filename, 'text/csv')}
    >
      <Download className="size-4" aria-hidden="true" /> Regions CSV
    </Button>
  )
}

export function DownloadIntervals({ result, selection }: { result: Analysis; selection: Selection }) {
  const filename = 'bc-tree-turnover-' + selection.forest + '-' + selection.period + '-intervals.csv'
  return (
    <Button
      variant="outline"
      size="sm"
      onClick={() => downloadText(dataTableCsv(result.intervals, intervalColumns), filename, 'text/csv')}
    >
      <Download className="size-4" aria-hidden="true" /> Intervals CSV
    </Button>
  )
}

export function ZoneTable({
  result,
  selection,
  print = false,
}: {
  result: Analysis
  selection: Selection
  print?: boolean
}) {
  return (
    <DataTable
      label="Ecological zone medians"
      rows={result.byZone}
      columns={zoneColumns}
      rowKey={(r) => r.zone}
      rowHeaders
      noun={['zone', 'zones']}
      compact={print}
      stickyHeader={!print}
      csvFileName={
        print ? undefined : ['bc-tree-turnover', selection.forest, selection.period, selection.basis, 'zones'].join('-')
      }
      tableClassName={
        print
          ? 'whitespace-normal [&_thead_th]:whitespace-normal [&_tbody_th]:leading-tight'
          : 'text-xs [&_td]:py-2 [&_tbody_th]:py-2'
      }
    />
  )
}

export function Records({ result, selection }: { result: Analysis; selection: Selection }) {
  const [open, setOpen] = useState(false)
  return (
    <section className="min-w-0 space-y-3" aria-labelledby="zone-heading">
      <h2 id="zone-heading" className="text-xl font-semibold tracking-tight">
        Ecological zones
      </h2>
      <p className="text-sm leading-6 text-muted-foreground">
        The groupings follow B.C.’s Biogeoclimatic Ecosystem Classification (BEC). Coastal and boreal each represent one
        zone here. The interior includes the two sub-boreal zones. Only zones with observations in this selection appear
        below.
      </p>
      <ZoneTable result={result} selection={selection} />
      <DisclosureCard
        title="Census intervals"
        open={open}
        onOpenChange={setOpen}
        summary={count(result.intervals.length, 'observation')}
      >
        {open && (
          <>
            <p>
              The CSV contains all {formatNumber(result.intervals.length)} selected intervals at full precision. A unit
              can appear more than once. The study uses anonymous identifiers for units and reports climate grid cells.
            </p>
            <DataTable
              label="Census intervals"
              rows={result.intervals}
              columns={intervalColumns}
              rowKey={(r) => r.unit + '-' + r.start}
              rowHeaders
              noun={['interval', 'intervals']}
              maxHeight="max-h-96"
              actions={<DownloadIntervals result={result} selection={selection} />}
            />
          </>
        )}
      </DisclosureCard>
    </section>
  )
}

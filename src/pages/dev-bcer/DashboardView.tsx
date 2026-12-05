import { useMemo, useState } from 'react'
import { RotateCcw } from 'lucide-react'
import { Button } from '@/components/ui/button'
import { InlineAlert } from '@/components/ui/map-panels'
import { EmptyHint, ListState } from '@/components/ui/result-list'
import { SegmentedControl } from '@/components/ui/segmented-control'
import { AppSelect } from '@/components/ui/select'
import { StatGroup } from '@/components/ui/stat-group'
import {
  EMPTY_EXPLORER_FILTERS,
  GAS_UNIT_LABELS,
  GAS_UNIT_OPTIONS,
  cleanText,
  convertGas,
  explorerSeries,
  explorerWells,
  formatMonth,
  formatValue,
  valueCounts,
  wellTitle,
  type ExplorerFilters,
} from '@/lib/bcer/data'
import { loadBcer, useBcerResource } from '@/lib/bcer/load'
import type {
  BcerAggregateProduction,
  BcerDashboard,
  BcerGasUnit,
  BcerOrientationFilter,
  BcerProductionExplorer,
  BcerWell,
} from '@/lib/bcer/types'
import { ColumnChart, Panel, RankedChart, SeriesChart } from './charts'
import type { BcerNav } from './nav'

const ORIENTATION_COLORS = ['#f97316', '#2563eb']

function WellLinks({ wells, nav, label }: { wells: readonly BcerWell[]; nav: BcerNav; label: string }) {
  if (!wells.length) return <EmptyHint>No wells.</EmptyHint>
  return (
    <ul aria-label={label} className="divide-y rounded-md border text-sm">
      {wells.map((well) => (
        <li key={well.waNum}>
          <button
            type="button"
            className="flex w-full items-center justify-between gap-3 px-3 py-1.5 text-left hover:bg-muted/50"
            onClick={() => nav.well(well.waNum)}
          >
            <span className="min-w-0">
              <span className="font-medium text-primary">WA {well.waNum}</span>
              <span className="block truncate text-xs text-muted-foreground">
                {wellTitle(well)} · {cleanText(well.operator)}
              </span>
            </span>
            <span className="shrink-0 text-xs tabular-nums">{formatValue(well.gasProd3Yr, 0)}</span>
          </button>
        </li>
      ))}
    </ul>
  )
}

export function DashboardView({
  nav,
  unit,
  onUnitChange,
}: {
  nav: BcerNav
  unit: BcerGasUnit
  onUnitChange: (unit: BcerGasUnit) => void
}) {
  const dashboard = useBcerResource('dashboard', () => loadBcer<BcerDashboard>('dashboard'))
  const aggregate = useBcerResource('aggregate', () => loadBcer<BcerAggregateProduction>('aggregate-production'))
  const gasLabel = GAS_UNIT_LABELS[unit]

  if (dashboard.loading) return <ListState loading />
  if (dashboard.error || !dashboard.data)
    return (
      <div className="p-3">
        <InlineAlert tone="error" title="Dashboard unavailable">
          {dashboard.error}
          <Button variant="outline" size="sm" className="ml-2" onClick={dashboard.retry}>
            Retry
          </Button>
        </InlineAlert>
      </div>
    )

  const data = dashboard.data
  const production = aggregate.data
  const monthly = (points: BcerAggregateProduction['monthlyProduction']) =>
    points.map((point, index) => ({ month: index + 1, value: convertGas(point.value, unit) }))
  const topArea = data.topAreas[0]

  return (
    <div className="space-y-3 p-3">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <StatGroup
          className="min-w-0 flex-1"
          variant="tiles"
          size="sm"
          items={[
            { label: 'Wells', value: formatValue(data.totalWells, 0) },
            {
              label: 'Horizontal',
              value: formatValue(data.totalHorizontal, 0),
              note: data.totalWells ? `${formatValue((data.totalHorizontal / data.totalWells) * 100, 1)} %` : undefined,
            },
            { label: 'Vertical', value: formatValue(data.totalVertical, 0) },
            { label: 'Data current to', value: data.dataCurrentTo, compact: true },
            {
              label: 'Top area',
              value: topArea?.areaDesc ?? '—',
              compact: true,
              note: topArea ? `${formatValue(topArea.count, 0)} wells` : undefined,
            },
          ]}
        />
        <label className="flex items-center gap-2 text-xs text-muted-foreground">
          Gas units
          <AppSelect
            value={unit}
            onValueChange={(value) => onUnitChange(value as BcerGasUnit)}
            options={GAS_UNIT_OPTIONS}
            triggerClassName="h-8 rounded-md text-xs"
          />
        </label>
      </div>

      {aggregate.error && <InlineAlert tone="error">{aggregate.error}</InlineAlert>}
      {production && (
        <>
          <p className="rounded-lg bg-muted/40 px-3 py-2 text-xs text-muted-foreground">
            {formatValue(production.wellCount, 0)} wells with production, first producing between{' '}
            {formatMonth(production.earliestFirstProd)} and {formatMonth(production.latestFirstProd)}. Monthly charts
            count months from each well's own first production (month 1), summed over every well.
          </p>
          <div className="grid gap-3 lg:grid-cols-2">
            <Panel title="Average daily gas, all zones" aside={`${gasLabel}/day`}>
              <SeriesChart
                data={monthly(production.monthlyAvgDaily)}
                xKey="month"
                lines={[{ key: 'value', name: 'Average daily', color: '#f59e0b' }]}
                unit={`${gasLabel}/day`}
                label="Average daily gas by month from first production"
                xLabel="Month from first production"
                formatX={(value) => `Month ${value}`}
              />
            </Panel>
            <Panel title="Monthly gas, all zones" aside={gasLabel}>
              <SeriesChart
                data={monthly(production.monthlyProduction)}
                xKey="month"
                lines={[{ key: 'value', name: 'Monthly gas', color: '#10b981' }]}
                unit={gasLabel}
                label="Monthly gas by month from first production"
                xLabel="Month from first production"
                formatX={(value) => `Month ${value}`}
              />
            </Panel>
            <Panel title="Gas by production year" aside={`${gasLabel}, year 1 = first 12 months`}>
              <ColumnChart
                data={production.calendarYearProduction.map((point, index) => ({
                  label: `Year ${index + 1}`,
                  value: convertGas(point.value, unit),
                }))}
                color="#06b6d4"
                unit={gasLabel}
                label="Gas by year from first production"
              />
            </Panel>
            <Panel title="Gas by fiscal year" aside={gasLabel}>
              <ColumnChart
                data={production.fiscalYearProduction.map((point) => ({
                  label: point.label,
                  value: convertGas(point.value, unit),
                }))}
                color="#0ea5e9"
                unit={gasLabel}
                label="Gas by fiscal year"
                angle={35}
              />
            </Panel>
          </div>
        </>
      )}

      <ProductionExplorer unit={unit} />

      <div className="grid gap-3 lg:grid-cols-2">
        <Panel title="Top areas by well count" aside="Pick a bar to open the area">
          <RankedChart
            data={data.topAreas.map((item) => ({
              key: String(item.areaCode ?? item.areaDesc),
              label: item.areaDesc,
              value: item.count,
            }))}
            color="#06b6d4"
            unit="wells"
            label="Top areas by well count"
            onSelect={(key) => nav.area(Number(key))}
          />
        </Panel>
        <Panel title="Top formations by well count" aside="Pick a bar to open the formation">
          <RankedChart
            data={data.topFormations.map((item) => ({
              key: String(item.formCode ?? item.formDesc),
              label: item.formDesc,
              value: item.count,
            }))}
            color="#10b981"
            unit="wells"
            label="Top formations by well count"
            onSelect={(key) => nav.formation(Number(key))}
          />
        </Panel>
        <Panel title="Orientation">
          <RankedChart
            data={data.orientationBreakdown.map((item, index) => ({
              key: item.orientation,
              label: item.orientation,
              value: item.count,
              color: ORIENTATION_COLORS[index % ORIENTATION_COLORS.length],
            }))}
            color="#f97316"
            unit="wells"
            label="Wells by orientation"
          />
        </Panel>
        <Panel title="Recent wells" aside="3-yr gas, 000 m³">
          <WellLinks wells={data.recentWells} nav={nav} label="Recent wells" />
        </Panel>
        <Panel title="Top producers" aside="3-yr gas, 000 m³" className="lg:col-span-2">
          <WellLinks wells={data.productionLeaders} nav={nav} label="Top producers" />
        </Panel>
      </div>
    </div>
  )
}

const ORIENTATIONS: ReadonlyArray<{ value: BcerOrientationFilter; label: string }> = [
  { value: 'all', label: 'All' },
  { value: 'horizontal', label: 'Horizontal' },
  { value: 'vertical', label: 'Vertical' },
]

/** Fiscal-year gas for any area, formation, operator and orientation, summed in the browser. */
function ProductionExplorer({ unit }: { unit: BcerGasUnit }) {
  const explorer = useBcerResource('explorer', () => loadBcer<BcerProductionExplorer>('production-explorer'))
  const [filters, setFilters] = useState<ExplorerFilters>(EMPTY_EXPLORER_FILTERS)
  const options = useMemo(() => {
    const wells = explorer.data?.wells ?? []
    const list = (values: Array<string | null>, all: string) => [
      { value: '', label: all },
      ...valueCounts(values).map((item) => ({ value: item.value, label: `${item.value} (${item.count})` })),
    ]
    return {
      area: list(
        wells.map((well) => well.areaDesc),
        'All areas',
      ),
      formation: list(
        wells.map((well) => well.formDesc),
        'All formations',
      ),
      operator: list(
        wells.map((well) => well.operator),
        'All operators',
      ),
    }
  }, [explorer.data])
  const shown = useMemo(() => (explorer.data ? explorerWells(explorer.data, filters) : []), [explorer.data, filters])
  const series = useMemo(
    () =>
      explorer.data
        ? explorerSeries(explorer.data, shown).map((point) => ({ ...point, value: convertGas(point.value, unit) }))
        : [],
    [explorer.data, shown, unit],
  )
  const gasLabel = GAS_UNIT_LABELS[unit]
  const filtered = Object.values(filters).some((value) => value !== '' && value !== 'all')
  const select = (key: 'area' | 'formation' | 'operator', label: string) => (
    <label className="block min-w-0 text-xs font-medium">
      {label}
      <AppSelect
        value={filters[key]}
        onValueChange={(value) => setFilters((current) => ({ ...current, [key]: value }))}
        options={options[key]}
        className="mt-1"
        triggerClassName="h-8 rounded-md text-xs"
      />
    </label>
  )

  return (
    <Panel
      title="Production explorer"
      aside={explorer.data ? `${formatValue(shown.length, 0)} wells · ${gasLabel}` : undefined}
    >
      {explorer.loading ? (
        <ListState loading />
      ) : explorer.error ? (
        <InlineAlert tone="error">{explorer.error}</InlineAlert>
      ) : (
        <div className="grid gap-3 lg:grid-cols-[minmax(220px,280px)_minmax(0,1fr)]">
          <div className="space-y-2">
            {select('area', 'Area')}
            {select('formation', 'Formation')}
            {select('operator', 'Operator')}
            <SegmentedControl
              label="Orientation"
              size="sm"
              value={filters.orientation}
              onChange={(value) => setFilters((current) => ({ ...current, orientation: value }))}
              options={ORIENTATIONS}
            />
            {filtered && (
              <Button variant="ghost" size="sm" onClick={() => setFilters(EMPTY_EXPLORER_FILTERS)}>
                <RotateCcw className="size-3.5" aria-hidden="true" />
                Reset
              </Button>
            )}
          </div>
          <ColumnChart
            data={series}
            color="#10b981"
            unit={gasLabel}
            label="Fiscal-year gas for the chosen wells"
            angle={35}
            height={280}
          />
        </div>
      )}
    </Panel>
  )
}

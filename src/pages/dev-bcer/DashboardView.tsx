import { useMemo, useState, type ReactNode } from 'react'
import { RotateCcw } from 'lucide-react'
import { Button } from '@/components/ui/button'
import {
  DashboardActions,
  DashboardLayoutPicker,
  DashboardWorkspace,
  useDashboardLayout,
} from '@/components/ui/dashboard-workspace'
import { InlineAlert } from '@/components/ui/map-panels'
import { ListState } from '@/components/ui/result-list'
import { SegmentedControl } from '@/components/ui/segmented-control'
import { AppSelect } from '@/components/ui/select'
import { StatGroup } from '@/components/ui/stat-group'
import { TilePane } from '@/components/ui/tiled-workspace'
import {
  EMPTY_EXPLORER_FILTERS,
  GAS_UNIT_LABELS,
  GAS_UNIT_OPTIONS,
  convertGas,
  explorerSeries,
  explorerWells,
  formatMonth,
  formatValue,
  valueCounts,
  type ExplorerFilters,
} from '@/lib/bcer/data'
import { loadBcer, useBcerResource } from '@/lib/bcer/load'
import type {
  BcerAggregateProduction,
  BcerDashboard,
  BcerGasUnit,
  BcerOrientationFilter,
  BcerProductionExplorer,
} from '@/lib/bcer/types'
import { ColumnChart, RankedChart, SeriesChart } from './charts'
import type { BcerNav } from './nav'
import { WellTable } from './WellTable'
import { BCER_DASHBOARD, BCER_DASHBOARD_COLUMNS, type DashboardPane } from './workspace'

const ORIENTATION_COLORS = ['#f97316', '#2563eb']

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
  const layout = useDashboardLayout(BCER_DASHBOARD)
  const [wellList, setWellList] = useState<'recent' | 'top'>('top')
  const [ranking, setRanking] = useState<'formations' | 'orientation'>('formations')

  if (dashboard.loading) return <ListState loading />
  if (dashboard.error || !dashboard.data)
    return (
      <div>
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

  const months = (value: number | string) => `Month ${value}`
  const pending = aggregate.error ? (
    <InlineAlert tone="error" title="Production totals unavailable">
      {aggregate.error}
      <Button variant="outline" size="sm" className="ml-2" onClick={aggregate.retry}>
        Retry
      </Button>
    </InlineAlert>
  ) : (
    <ListState loading />
  )
  const monthHelp =
    production &&
    `${formatValue(production.wellCount, 0)} wells with production, first producing between ${formatMonth(production.earliestFirstProd)} and ${formatMonth(production.latestFirstProd)}. Months count from each well's own first production (month 1), summed over every well.`
  const contents: Record<DashboardPane, ReactNode> = {
    daily: (
      <TilePane title="Average daily gas, all zones" aside={`${gasLabel}/day`} help={monthHelp}>
        {() =>
          production ? (
            <SeriesChart
              height="fill"
              data={monthly(production.monthlyAvgDaily)}
              xKey="month"
              lines={[{ key: 'value', name: 'Average daily', color: '#f59e0b' }]}
              unit={`${gasLabel}/day`}
              label="Average daily gas by month from first production"
              xLabel="Month from first production"
              formatX={months}
            />
          ) : (
            pending
          )
        }
      </TilePane>
    ),
    monthly: (
      <TilePane title="Monthly gas, all zones" aside={gasLabel} help={monthHelp}>
        {() =>
          production ? (
            <SeriesChart
              height="fill"
              data={monthly(production.monthlyProduction)}
              xKey="month"
              lines={[{ key: 'value', name: 'Monthly gas', color: '#10b981' }]}
              unit={gasLabel}
              label="Monthly gas by month from first production"
              xLabel="Month from first production"
              formatX={months}
            />
          ) : (
            pending
          )
        }
      </TilePane>
    ),
    year: (
      <TilePane title="Gas by production year" aside={`${gasLabel}, year 1 = first 12 months`}>
        {() =>
          production ? (
            <ColumnChart
              height="fill"
              data={production.calendarYearProduction.map((point, index) => ({
                label: `Year ${index + 1}`,
                value: convertGas(point.value, unit),
              }))}
              color="#06b6d4"
              unit={gasLabel}
              label="Gas by year from first production"
            />
          ) : (
            pending
          )
        }
      </TilePane>
    ),
    fiscal: (
      <TilePane title="Gas by fiscal year" aside={gasLabel}>
        {() =>
          production ? (
            <ColumnChart
              height="fill"
              data={production.fiscalYearProduction.map((point) => ({
                label: point.label,
                value: convertGas(point.value, unit),
              }))}
              color="#0ea5e9"
              unit={gasLabel}
              label="Gas by fiscal year"
              angle={35}
            />
          ) : (
            pending
          )
        }
      </TilePane>
    ),
    explorer: <ProductionExplorer unit={unit} />,
    areas: (
      <TilePane title="Top areas by well count" help="Pick a bar to open the area.">
        {() => (
          <RankedChart
            height="fill"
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
        )}
      </TilePane>
    ),
    formations: (
      <TilePane
        title={ranking === 'formations' ? 'Top formations by well count' : 'Wells by orientation'}
        heading={
          <SegmentedControl
            label="Wells ranked by"
            size="sm"
            fullWidth={false}
            value={ranking}
            onChange={setRanking}
            options={[
              { value: 'formations', label: 'Top formations' },
              { value: 'orientation', label: 'Orientation' },
            ]}
          />
        }
        help={ranking === 'formations' ? 'Pick a bar to open the formation.' : undefined}
      >
        {() =>
          ranking === 'formations' ? (
            <RankedChart
              height="fill"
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
          ) : (
            <RankedChart
              height="fill"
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
          )
        }
      </TilePane>
    ),
    wells: (
      <TilePane
        title={wellList === 'recent' ? 'Recent wells' : 'Top producers'}
        heading={
          <SegmentedControl
            label="Wells listed"
            size="sm"
            fullWidth={false}
            value={wellList}
            onChange={setWellList}
            options={[
              { value: 'top', label: 'Top producers' },
              { value: 'recent', label: 'Recent wells' },
            ]}
          />
        }
      >
        {() =>
          wellList === 'recent' ? (
            <WellTable
              key="recent"
              fill
              label="Recent wells"
              wells={data.recentWells}
              nav={nav}
              fileName="bcer-recent-wells"
            />
          ) : (
            <WellTable
              key="top"
              fill
              label="Top producers"
              wells={data.productionLeaders}
              nav={nav}
              fileName="bcer-top-producers"
            />
          )
        }
      </TilePane>
    ),
  }

  return (
    <>
      <DashboardActions>
        {/* The inline row is a size container, so in a header it needs a width of its own. */}
        <StatGroup
          className="w-60 shrink-0"
          variant="inline"
          items={[
            { label: 'Wells', value: formatValue(data.totalWells, 0) },
            { label: 'Horizontal', value: formatValue(data.totalHorizontal, 0) },
            { label: 'Vertical', value: formatValue(data.totalVertical, 0) },
          ]}
        />
        <GasUnitField unit={unit} onChange={onUnitChange} />
        <DashboardLayoutPicker config={BCER_DASHBOARD} layout={layout} label="Dashboard layout" />
      </DashboardActions>
      <DashboardWorkspace columns={BCER_DASHBOARD_COLUMNS} contents={contents} layout={layout} />
    </>
  )
}

/** The gas unit every BCER view and record reads in. */
export function GasUnitField({ unit, onChange }: { unit: BcerGasUnit; onChange: (unit: BcerGasUnit) => void }) {
  return (
    <label className="flex shrink-0 items-center gap-2 text-xs text-muted-foreground">
      Gas units
      <AppSelect
        value={unit}
        onValueChange={(value) => onChange(value as BcerGasUnit)}
        options={GAS_UNIT_OPTIONS}
        triggerClassName="h-8 rounded-md text-xs"
      />
    </label>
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
      orientation: [...ORIENTATIONS],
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
  const select = (key: 'area' | 'formation' | 'operator' | 'orientation', label: string) => (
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
    <TilePane
      title="Production explorer"
      aside={explorer.data ? `${formatValue(shown.length, 0)} wells · ${gasLabel}` : undefined}
      help="Fiscal-year gas for any area, formation, operator and orientation."
      actions={
        filtered && (
          <Button variant="ghost" size="sm" onClick={() => setFilters(EMPTY_EXPLORER_FILTERS)}>
            <RotateCcw className="size-3.5" aria-hidden="true" />
            Reset
          </Button>
        )
      }
    >
      {() =>
        explorer.loading ? (
          <ListState loading />
        ) : explorer.error ? (
          <InlineAlert tone="error">{explorer.error}</InlineAlert>
        ) : (
          <>
            <div className="mb-2 grid shrink-0 grid-cols-2 items-end gap-2 xl:grid-cols-4">
              {select('area', 'Area')}
              {select('formation', 'Formation')}
              {select('operator', 'Operator')}
              {select('orientation', 'Orientation')}
            </div>
            <ColumnChart
              data={series}
              color="#10b981"
              unit={gasLabel}
              label="Fiscal-year gas for the chosen wells"
              angle={35}
              height="fill"
            />
          </>
        )
      }
    </TilePane>
  )
}

import { useMemo } from 'react'
import { CalculationTable } from '@/components/ui/calculation-results'
import { table } from '../forest-patches/project'
import type { Plan } from './plan'
import type { PlanAnalysis } from './planAnalysis'
import { wholeUnit } from './targetReading'

const formatter = new Intl.NumberFormat(undefined, { maximumFractionDigits: 1 })
const fmt = (n: number | null | undefined) => (n == null ? null : formatter.format(n))

/**
 * Every period of every schedule as rows: the chart's figures as a table, and its table view.
 * "Distance grew" is how much the four classes' distances from their targets, added, grew since the
 * period before (the order's trend test, `distributionTrend`); "A class moved away" is whether any one
 * class moved farther, the evidence of which classes did. Both, and the shares, wait for the whole unit's
 * openings: until then the classes are plain hectares.
 */
export function PeriodTable({ plan, result, year }: { plan: Plan; result: PlanAnalysis; year: number }) {
  const unit = wholeUnit(plan)
  const names = Object.fromEntries(plan.schedules.map((s) => [s.id, s.name]))
  const rows = useMemo(
    () =>
      result.runs.flatMap((run) =>
        run.periods.map((period, i) => ({
          key: run.schedule + period.year,
          run,
          period,
          movedAway: run.movedAway[i],
          growth: run.distanceGrowth[i],
        })),
      ),
    [result],
  )
  type Row = (typeof rows)[number]
  return (
    <div className="flex min-h-0 flex-1 flex-col p-2" data-testid="block-planning-table">
      <CalculationTable
        fill
        caption={`Young forest by period and schedule · ${plan.area.district} · ${plan.area.ndu}`}
        rows={rows}
        rowKey={(r) => r.key}
        columns={[
          {
            label: 'Schedule · year',
            render: (r) => (
              <span className="block w-32 break-words">
                {names[r.run.schedule] ?? r.run.schedule} · {r.period.year}
                {r.period.year === year ? ' ◂' : ''}
              </span>
            ),
          },
          { label: 'Young ha', render: (r) => fmt(r.period.totalHa) },
          { label: 'Patches', render: (r) => r.period.patches },
          ...table.labels.map((label, b) => ({
            label: `${label} ${unit ? '%' : 'ha'}`,
            render: (r: Row) => fmt(unit ? r.period.classes[b].percent : r.period.classes[b].ha),
          })),
          ...(rows.some((r) => r.period.unclassifiedHa >= 0.05)
            ? [{ label: 'Unclassified ha', render: (r: Row) => fmt(r.period.unclassifiedHa) }]
            : []),
          ...(unit
            ? [
                {
                  label: 'Distance grew (points)',
                  render: (r: Row) => (r.growth === null ? '—' : r.growth > 0 ? `+${fmt(r.growth)}` : fmt(r.growth)),
                },
                {
                  label: 'A class moved away',
                  render: (r: Row) => (r.movedAway === null ? '—' : r.movedAway ? 'Yes' : 'No'),
                },
              ]
            : []),
        ]}
      />
    </div>
  )
}

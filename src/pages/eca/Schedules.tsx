import { useMemo } from 'react'
import { ChartViewport, LineBandChart, type XYDomain } from '@pgmaps/geo-toolkit/visualizations/react'
import { FigureMenu } from '@/components/FigureMenu'
import { InfoTip } from '@/components/ui/info-tip'
import * as plots from '@/lib/plotExport'
import { useTheme } from '@/lib/theme/ThemeProvider'
import { scheduleColour } from '../block-planning/colors'
import { exceeds, type Basin } from './model'
import { barTop } from './past'
import { compareSchedules, type Limit, type PlanSchedule, type Scenario } from './room'

const whole = new Intl.NumberFormat('en-CA', { maximumFractionDigits: 0 })
const pct = (x: number) => x.toFixed(1) + '%'
type Point = { x: number; y: number | null }

/** The basin's ECA under each schedule of the plan: one line each, then the figures behind them. */
export function Schedules({
  basin,
  schedules,
  current,
  settings,
  limit,
}: {
  basin: Basin
  schedules: readonly PlanSchedule[]
  /** The schedule the block came with. */
  current?: string
  settings: Scenario['settings']
  limit?: Limit & { name: string }
}) {
  const dark = useTheme().resolvedTheme === 'dark'
  const { years, fire } = settings
  const outlooks = useMemo(() => compareSchedules(basin, { years, fire }, schedules), [basin, years, fire, schedules])
  const [first, last] = [outlooks[0].years[0].year, outlooks[0].years.at(-1)!.year]
  const top = barTop([...outlooks.map((o) => o.highest.percent), limit?.limit ?? 0])
  const extent: XYDomain = [first, last, 0, top]
  const series = [
    ...outlooks.map((o, i) => ({
      id: o.id,
      label: o.name,
      color: scheduleColour(i, dark),
      strokeWidth: o.id === current ? 2.5 : 2,
      points: o.years.map((y): Point => ({ x: y.year, y: y.percent })),
    })),
    ...(limit
      ? [
          {
            id: 'limit',
            label: `Limit ${limit.limit}%`,
            color: dark ? '#f87171' : '#b91c1c',
            strokeWidth: 1.5,
            points: [first, last].map((x): Point => ({ x, y: limit.limit })),
          },
        ]
      : []),
  ]
  const same = outlooks.every((o) => o.years.every((y, i) => Math.abs(y.percent - outlooks[0].years[i].percent) < 1e-6))
  return (
    <section className="space-y-3" aria-label="Schedules side by side">
      <FigureMenu
        build={() =>
          plots.lines(
            `ECA of ${basin.name} by schedule`,
            'Year',
            '% of the basin',
            series.map((line) => ({
              name: line.label,
              color: line.color,
              points: line.points.map((p) => [p.x, p.y] as const),
            })),
          )
        }
      >
        <ChartViewport className="h-48 [contain:size]" minHeight={150} initialHeight={190}>
          {(height) => (
            <LineBandChart<Point>
              series={series}
              height={height}
              extent={extent}
              label={`ECA of ${basin.name} each year from ${first} to ${last}, by schedule`}
              xAxis={{ format: (v) => String(Math.round(v)) }}
              yAxis={{ width: 44, format: (v) => `${Math.round(v)}%` }}
              highlightOnHover
              renderTooltip={(point, { label }) => (
                <>
                  <div className="font-medium">
                    {label} · {point.x}
                  </div>
                  {point.y !== null && <div>ECA {pct(point.y)}</div>}
                </>
              )}
            />
          )}
        </ChartViewport>
      </FigureMenu>
      <table className="w-full text-right text-xs tabular-nums">
        <thead className="text-muted-foreground">
          <tr className="align-bottom">
            {['Schedule', 'Cut here, ha', 'Highest ECA', 'Year'].map((h, i) => (
              <th key={h} scope="col" className={'pb-1 font-normal' + (i ? '' : ' text-left')}>
                {h}
              </th>
            ))}
          </tr>
        </thead>
        <tbody>
          {outlooks.map((o, i) => {
            const over = limit && exceeds(o.highest.percent, limit.limit, limit.strict)
            return (
              <tr key={o.id} className="border-t align-top">
                <th scope="row" className="py-1.5 pr-2 text-left font-normal">
                  <span className="flex items-start gap-1.5">
                    <span
                      aria-hidden="true"
                      className="mt-1.5 h-0.5 w-3 shrink-0 rounded"
                      style={{ background: scheduleColour(i, dark) }}
                    />
                    <span className={o.id === current ? 'font-semibold' : undefined}>
                      {o.name}
                      {o.id === current && <span className="font-normal text-muted-foreground"> · this block’s</span>}
                    </span>
                  </span>
                </th>
                <td className="py-1.5">{o.cuts ? whole.format(o.ha) : '—'}</td>
                <td className="py-1.5">
                  <strong>{pct(o.highest.percent)}</strong>
                  {over && <span className="block text-destructive">over {limit.limit}%</span>}
                </td>
                <td className="py-1.5">{o.highest.year}</td>
              </tr>
            )
          })}
        </tbody>
      </table>
      <p className="flex items-center gap-1 text-xs text-muted-foreground">
        {same
          ? 'Every schedule gives the same result in this watershed.'
          : 'The highest year is the one a limit is tested in.'}
        <InfoTip label="About this comparison">
          Every block of each schedule that falls in this watershed, on top of the past harvest and fire, with nothing
          else cut or burned. The same recovery and fire effect are used for all.
          {limit && ` The red line is ${limit.name}, ${limit.limit}%.`}
        </InfoTip>
      </p>
    </section>
  )
}

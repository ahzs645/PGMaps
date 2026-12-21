import { AnalysisFigureButton } from '@/components/AnalysisFigureButton'
import { useTheme } from '@/lib/theme/ThemeProvider'
import { ChartViewport, LineBandChart } from '@pgmaps/geo-toolkit/visualizations/react'
import { InfoTip } from '@/components/ui/info-tip'
import { InlineAlert } from '@/components/ui/map-panels'
import { MAX_COLOURED_SCHEDULES, scheduleColour } from './colors'
import { TARGET_COLOUR, trendPanels, trendFigure } from './trendFigure'
import type { Plan } from './plan'
import type { PlanAnalysis } from './planAnalysis'

const percent = (value: number) => `${value.toFixed(value < 10 ? 1 : 0)}%`

type Point = { x: number; y: number | null; schedule: string }

/**
 * The four Table 7 size classes as small multiples: each class's share of young forest over the
 * projection, one line per schedule, against the order's target for the sub-unit. The order sets
 * a trend toward each class's target and no score for the four together, so they are never
 * combined into one line.
 */
export function TrendChart({ plan, result, year }: { plan: Plan; result: PlanAnalysis; year: number }) {
  const { resolvedTheme } = useTheme()
  const dark = resolvedTheme === 'dark'
  const { years, panels, published, observedColour } = trendPanels(plan, result, dark)
  const overflow = plan.schedules.length > MAX_COLOURED_SCHEDULES
  return (
    <div
      className="flex min-h-0 flex-1 flex-col gap-2 overflow-auto p-2 [container-type:inline-size]"
      data-testid="block-planning-trend"
    >
      <ul className="flex flex-wrap gap-x-3 gap-y-1 text-xs text-foreground" aria-label="Schedules">
        {plan.schedules.map((s, i) => (
          <li key={s.id} className="flex items-center gap-1.5">
            <span className="inline-block h-0.5 w-4 rounded" style={{ background: scheduleColour(i, dark) }} />
            <span className={s.id === plan.reviewSchedule ? 'font-semibold' : undefined}>
              {s.name}
              {s.id === plan.reviewSchedule && <span className="text-muted-foreground"> · under review</span>}
            </span>
          </li>
        ))}
        <li className="flex items-center gap-1.5">
          <span className="inline-block h-px w-4" style={{ background: TARGET_COLOUR }} />
          <span>Order target</span>
          <InfoTip label="About patch trends">
            Each chart shows the share of young forest (ages 0–20) in one patch class. PGMaps compares all four shares
            with Table 7 by summing their absolute differences in percentage points. The order does not prescribe a
            numerical trend test. Method pg-2005-buffer-v1.
            {published && ' The Board used different inventories. Its figures are separate from the projection.'}
          </InfoTip>
        </li>
        {published && (
          <li className="flex items-center gap-1.5">
            <span className="inline-block h-0.5 w-4 rounded" style={{ background: observedColour }} />
            <span>Published 2015 and 2018 (Forest Practices Board) · 2018 used revised 2017 guidance</span>
          </li>
        )}
      </ul>
      <div>
        <AnalysisFigureButton label="Patch trends · four classes" build={() => trendFigure(plan, result)} />
      </div>
      {overflow && (
        <InlineAlert tone="info">
          Schedules past the eighth are drawn in grey. Compare them in the period table.
        </InlineAlert>
      )}
      <div className="grid grow shrink-0 auto-rows-fr gap-3 [@container(min-width:28rem)]:grid-cols-2">
        {panels.map((panel) => (
          <figure key={panel.bin} className="flex min-w-0 flex-col">
            <figcaption className="text-xs font-medium text-foreground">
              Patches {panel.label}
              <span className="font-normal text-muted-foreground">
                {panel.target === null ? ' · no target' : ` · target ${percent(panel.target)}`}
              </span>
            </figcaption>
            <ChartViewport className="min-h-[150px] flex-1 [contain:size]" minHeight={150} initialHeight={150}>
              {(height) => (
                <LineBandChart<Point>
                  series={panel.series}
                  height={height}
                  extent={panel.extent}
                  label={`Share of young forest in patches ${panel.label}, ${plan.area.ndu}, ${years[0]}–${years.at(-1)}, by schedule`}
                  xAxis={{
                    format: (v) => String(Math.round(v)),
                    ticks: [
                      ...(published ? [published.observations[0].year] : []),
                      ...years.filter((_, i) => i % 2 === 0),
                    ],
                  }}
                  yAxis={{ width: 56, format: (v) => `${Math.round(v)}%` }}
                  highlightOnHover
                  renderTooltip={(point, series) => (
                    <>
                      <div className="font-medium">
                        {series.label} · {point.x}
                        {point.x === year ? ' (on the map)' : ''}
                      </div>
                      <div>{point.y === null ? 'No young forest' : percent(point.y)}</div>
                    </>
                  )}
                />
              )}
            </ChartViewport>
          </figure>
        ))}
      </div>
    </div>
  )
}

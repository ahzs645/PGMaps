import { Ellipsis } from 'lucide-react'
import { FigureMenu } from '@/components/FigureMenu'
import { useTheme } from '@/lib/theme/ThemeProvider'
import { ChartViewport, LineBandChart } from '@pgmaps/geo-toolkit/visualizations/react'
import { SelectField } from '@/components/ui/form-field'
import { InfoTip } from '@/components/ui/info-tip'
import { InlineAlert } from '@/components/ui/map-panels'
import { MarkedBarRow } from '@/components/ui/marked-bar'
import { ToolbarPopover } from '@/components/ui/toolbar-popover'
import { SegmentedControl } from '@/components/ui/segmented-control'
import { MAX_COLOURED_SCHEDULES, scheduleColour } from './colors'
import {
  FEW_PATCHES,
  lastYoung,
  TARGET_COLOUR,
  trendFigure,
  trendPanels,
  yearFigure,
  yearGroups,
  type TrendPoint,
  type TrendView,
} from './trendFigure'
import type { Plan } from './plan'
import type { PlanAnalysis } from './planAnalysis'

const whole = new Intl.NumberFormat(undefined, { maximumFractionDigits: 0 })
const fine = new Intl.NumberFormat(undefined, { maximumFractionDigits: 1 })
const figure = (value: number, unit: string) =>
  unit === '%' ? `${(value < 10 ? fine : whole).format(value)}%` : `${whole.format(value)} ${unit}`
const behind = (ha: number, patches: number) =>
  ha > 0 ? `${whole.format(ha)} ha in ${patches} ${patches === 1 ? 'patch' : 'patches'}` : 'No young forest'
const listed = (items: string[]) =>
  items.length < 2 ? (items[0] ?? '') : items.slice(0, -1).join(', ') + ' and ' + items.at(-1)

/** How the graphs are drawn. Kept by the page, whose panel header holds the menu. */
export interface TrendLook {
  view: TrendView
  form: 'lines' | 'bars'
}

/** The graphs' choices, in a menu beside the panel's full screen button. */
export function TrendOptions({
  look,
  setLook,
  years,
  year,
  setYear,
}: {
  look: TrendLook
  setLook: (look: TrendLook) => void
  years: number[]
  year: number
  setYear: (year: number) => void
}) {
  return (
    <ToolbarPopover
      label="Graph options"
      icon={<Ellipsis className="size-4" />}
      variant="ghost"
      buttonSize="field"
      align="end"
      width={240}
    >
      <div className="space-y-3 p-3">
        <SegmentedControl
          label="What to graph"
          size="sm"
          value={look.view}
          options={[
            { value: 'overall', label: 'Overall' },
            { value: 'classes', label: 'By patch size' },
          ]}
          onChange={(view) => setLook({ ...look, view })}
        />
        <SegmentedControl
          label="How to draw it"
          size="sm"
          value={look.form}
          options={[
            { value: 'lines', label: 'Lines' },
            { value: 'bars', label: 'Bars' },
          ]}
          onChange={(form) => setLook({ ...look, form })}
        />
        {look.form === 'bars' && (
          <SelectField label="Year" value={String(year)} onValueChange={(next) => setYear(Number(next))}>
            {years.map((y) => (
              <option key={y} value={y}>
                {y}
              </option>
            ))}
          </SelectField>
        )}
      </div>
    </ToolbarPopover>
  )
}

/**
 * Young forest under every schedule, read two ways and drawn two ways. **Overall** is the distance of
 * the whole distribution from Table 7 with the hectares behind it; **By patch size** is each class's
 * share against its target. Lines run over the projection, bars set the schedules side by side in
 * the year on the map. The distance is PGMaps' measure of the order's "trend toward" the targets
 * (`distributionDistance`), and says so: the order gives no combined score.
 */
export function TrendChart({
  plan,
  result,
  year,
  look: { view, form },
}: {
  plan: Plan
  result: PlanAnalysis
  year: number
  look: TrendLook
}) {
  const dark = useTheme().resolvedTheme === 'dark'
  const { years, panels, published, observedColour } = trendPanels(plan, result, dark, view)
  const ends = lastYoung(plan, result)
  const classes = view === 'classes'
  /** One opening can swing these, which a line shows as a dot. */
  const few = (n: number) => (n > 0 && n <= FEW_PATCHES ? ` · ${n} ${n === 1 ? 'patch' : 'patches'}` : '')
  const tip = (
    <InfoTip label="About patch trends">
      {ends.length > 0 && (
        <span className="mb-1 block">
          {`Lines stop when no young forest is left: after ${listed(ends.map((e) => `${e.year} (${e.names.join(', ')})`))}. No new fire or other harvest is added.`}
        </span>
      )}
      {!plan.area.unit && (
        <span className="mb-1 block">
          {plan.baseline.length
            ? `Only the ${plan.baseline.length} past openings loaded and this plan’s blocks are counted, not the whole reporting unit.`
            : 'Only this plan’s blocks are counted, not the whole reporting unit.'}
        </span>
      )}
      <span className="block">
        Young forest is aged 0–20. The order sets a target share for each patch size and asks for a trend toward them.
        It gives no combined score or yearly test.
      </span>
      <span className="mt-1 block">
        Distance is PGMaps’ measure: how far the four shares are from their targets, added in percentage points. Zero is
        on target, and lower is closer. Openings that join can bring it down and still be over the opening size limit.
      </span>
      <span className="mt-1 block">
        A dot, or a bar with its patches counted, is a period with three patches or fewer, where one opening can swing
        the result. PGMaps chose that cut-off. A gap in distance also means a patch fell between two size classes.
        Method pg-2005-buffer-v1.
      </span>
      {published && (
        <span className="mt-1 block">
          The Forest Practices Board used other inventories, and revised guidance for 2018. Do not read its figures as
          the start of a line.
        </span>
      )}
    </InfoTip>
  )
  return (
    <div
      className="flex min-h-0 flex-1 flex-col gap-2 overflow-auto p-2 [container-type:inline-size]"
      data-testid="block-planning-trend"
    >
      {form === 'lines' && (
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
          {classes && (
            <li className="flex items-center gap-1.5">
              <span className="inline-block h-px w-4" style={{ background: TARGET_COLOUR }} />
              <span>Order target</span>
            </li>
          )}
          <li className="order-last flex items-center">{tip}</li>
          {classes && published && (
            <li className="flex items-center gap-1.5">
              <span className="inline-block size-1.5 rounded-full" style={{ background: observedColour }} />
              <span>Forest Practices Board, 2015 and 2018</span>
            </li>
          )}
        </ul>
      )}
      {plan.schedules.length > MAX_COLOURED_SCHEDULES && (
        <InlineAlert tone="info">
          Schedules past the eighth are drawn in grey. Compare them in the period table.
        </InlineAlert>
      )}
      {form === 'bars' ? (
        <>
          <p className="flex items-center text-xs text-foreground">
            In {year}, the year on the map
            {tip}
          </p>
          <FigureMenu
            label={`Patches in ${year}`}
            build={() => yearFigure(plan, result, view, year)}
            className="space-y-4"
          >
            {yearGroups(plan, result, dark, view, year).map((group) => (
              <figure key={group.id}>
                <figcaption className="text-xs font-medium text-foreground">
                  {group.label}
                  {group.target !== undefined && (
                    <span className="font-normal text-muted-foreground"> · target {figure(group.target, '%')}</span>
                  )}
                </figcaption>
                <ul className="mt-1 space-y-1">
                  {group.bars.map((bar) => (
                    <MarkedBarRow
                      key={bar.id}
                      label={<span className={bar.id === plan.reviewSchedule ? 'font-semibold' : ''}>{bar.label}</span>}
                      figure={
                        bar.value === null
                          ? bar.ha > 0
                            ? 'Not measured'
                            : 'No young forest'
                          : group.id === 'area'
                            ? behind(bar.ha, bar.patches)
                            : figure(bar.value, group.unit) +
                              (classes ? ` · ${whole.format((bar.value * bar.ha) / 100)} ha` : '') +
                              few(bar.patches)
                      }
                      value={bar.value}
                      max={group.max}
                      mark={group.target}
                      color={bar.color}
                    />
                  ))}
                </ul>
              </figure>
            ))}
          </FigureMenu>
        </>
      ) : (
        <FigureMenu
          label={classes ? 'Patch trends · four classes' : 'Patch trends · overall'}
          build={() => trendFigure(plan, result, view)}
          className="grid grow shrink-0 auto-rows-fr gap-3 [@container(min-width:24rem)]:grid-cols-2"
        >
          {panels.map((panel) => (
            <figure key={panel.id} className="flex min-w-0 flex-col">
              <figcaption className="text-xs font-medium text-foreground">
                {panel.label}
                <span className="font-normal text-muted-foreground">
                  {!classes
                    ? ` · ${panel.id === 'distance' ? 'points, lower is closer' : panel.unit}`
                    : panel.target === undefined
                      ? ' · no target'
                      : ` · target ${figure(panel.target, '%')}`}
                </span>
              </figcaption>
              <ChartViewport className="min-h-[150px] flex-1 [contain:size]" minHeight={150} initialHeight={150}>
                {(height) => (
                  <LineBandChart<TrendPoint>
                    series={panel.series}
                    height={height}
                    extent={panel.extent}
                    label={`${panel.measure}, ${plan.area.ndu}, ${years[0]}–${years.at(-1)}, by schedule`}
                    xAxis={{
                      format: (v) => String(Math.round(v)),
                      ticks: [
                        ...(classes && published ? [published.observations[0].year] : []),
                        ...years.filter((_, i) => i % (classes ? 4 : 2) === 0),
                      ],
                    }}
                    yAxis={{ width: 48, format: (v) => `${whole.format(v)}${classes ? '%' : ''}` }}
                    highlightOnHover
                    renderTooltip={(point, series) => {
                      const same = panel.series.filter(
                        (s) =>
                          s.id !== series.id &&
                          s.points.some((p) => p.ha !== undefined && p.x === point.x && p.y === point.y),
                      )
                      return (
                        <>
                          <div className="font-medium">
                            {series.label} · {point.x}
                            {point.x === year ? ' (on the map)' : ''}
                          </div>
                          {point.y !== null && panel.id !== 'area' && <div>{figure(point.y, panel.unit)}</div>}
                          {point.ha !== undefined && <div>{behind(point.ha, point.patches ?? 0)}</div>}
                          {point.ha !== undefined && same.length > 0 && (
                            <div>Same: {listed(same.map((s) => s.label))}</div>
                          )}
                        </>
                      )
                    }}
                  />
                )}
              </ChartViewport>
            </figure>
          ))}
        </FigureMenu>
      )}
    </div>
  )
}

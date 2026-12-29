import { FigureMenu } from '@/components/FigureMenu'
import * as plots from '@/lib/plotExport'
import { useState } from 'react'
import { CalendarDays, PanelsTopLeft, PanelLeft, Trees } from 'lucide-react'
import { ChartViewport, LineBandChart } from '@pgmaps/geo-toolkit/visualizations/react'
import { Button } from '@/components/ui/button'
import { ColumnHeader, EngineeringTable } from '@/components/ui/engineering-table'
import { SelectField } from '@/components/ui/form-field'
import { InlineAlert } from '@/components/ui/map-panels'
import { Projectable, useProjected } from '@/components/ui/movable-content'
import { SegmentedControl } from '@/components/ui/segmented-control'
import { StatGroup } from '@/components/ui/stat-group'
import { TableFrame } from '@/components/ui/table-frame'
import { TextButton } from '@/components/ui/text-button'
import { ToolSection, ToolSubsection } from '@/components/ui/tool-section'
import { useTheme } from '@/lib/theme/ThemeProvider'
import { scheduleColour } from '../colors'
import { requestedEntry, standWindow, periodYears, type Block } from '../plan'
import { standAt } from '../standDynamics'
import { standTrace } from '../standReports'
import type { StandView } from '../workspace'
import { StandEditor } from './StandEditor'
import { TreatmentEditor } from './TreatmentEditor'
import type { StepProps } from './types'

export type StandPlacement = { slot: string; tiled: boolean; view: StandView; toggle: () => void }

type ProjectionProps = Pick<StepProps, 'plan' | 'shown' | 'setShown'> & { block: Block }
const volumeLabel = (v: number | null) => (v === null ? '—' : v.toFixed(1))

/** Only the results move. The editors stay in Schedules even with the tile open. */
function StandProjection({ plan, block, shown, setShown, tileView }: ProjectionProps & { tileView: StandView }) {
  const tiled = useProjected()
  // A tile's saved view never hides controls or results in the Schedules sidebar.
  const view = tiled ? tileView : 'overview'
  const overview = view === 'overview'
  const showGraph = overview || view === 'graph'
  const growthTable = view === 'tables' || view === 'growth'
  const showTiming = overview || view === 'tables' || view === 'timing'
  const showActivities = overview || view === 'tables' || view === 'activities'
  const showHistory = overview || view === 'tables' || view === 'history'
  const [metric, setMetric] = useState<'age' | 'volume'>('volume')
  const { resolvedTheme } = useTheme()
  const { stand } = block
  const { first, last } = standWindow(plan)
  const choice = stand?.curve.length ? metric : 'age'
  const forecasts = plan.schedules.map((schedule, i) => {
    const entry = requestedEntry(plan, schedule.id, block.id)
    const run = standTrace(plan, block, entry)
    const points =
      stand && (showGraph || growthTable)
        ? Array.from({ length: last - first + 1 }, (_, index) => {
            const year = first + index
            return { x: year, y: standAt(stand, year, run)[choice] }
          })
        : []
    return {
      schedule,
      run,
      series: {
        id: schedule.id,
        label: schedule.name,
        color: scheduleColour(i, resolvedTheme === 'dark'),
        points,
        strokeWidth: schedule.id === shown.schedule ? 2.75 : 1.5,
      },
    }
  })
  const active = forecasts.find((f) => f.schedule.id === shown.schedule) ?? forecasts[0]
  const series = forecasts.map((f) => f.series)
  const values = series.flatMap((s) => s.points.flatMap((p) => (p.y === null ? [] : [p.y])))
  const dates = [...new Set(forecasts.flatMap((f) => f.run?.steps.map((step) => step.year) ?? []))].sort(
    (a, b) => a - b,
  )
  const current = stand && standAt(stand, shown.year, active.run)
  return (
    <div className="space-y-3">
      {!stand && tiled && (showGraph || growthTable) && (
        <p className="text-xs text-muted-foreground">
          Add inventory in Schedules → Stand dynamics to project growth for {block.name}.
        </p>
      )}
      {view !== 'history' && active.run?.reason && (
        <InlineAlert tone="warning" title="All activities deferred">
          {active.run.reason}
        </InlineAlert>
      )}
      <div
        className={
          tiled && stand && overview
            ? 'grid gap-3 [@container(min-width:55rem)]:grid-cols-[minmax(0,1.4fr)_minmax(24rem,1fr)] [@container(min-width:55rem)]:gap-6'
            : 'space-y-3'
        }
      >
        {stand && current && (showGraph || growthTable) && (
          <ToolSubsection
            className="min-w-0"
            title={growthTable ? 'Growth by year' : `${active.schedule.name} · ${shown.year}`}
            help={
              <>
                <span className="mb-1 block break-words font-medium">Inventory · {stand.source}</span>
                The year-end projection interpolates the yield table. Partial cuts reduce subsequent volume in
                proportion to the cohort left standing. The final cut resets age and starts the curve again. A dash
                means the observation or curve does not cover that year.
              </>
            }
          >
            {overview && (
              <StatGroup
                variant="tiles"
                size="sm"
                columns={2}
                items={[
                  { label: 'Stand age (yr)', value: current.age ?? '—' },
                  { label: 'Standing m³/ha', value: volumeLabel(current.volume) },
                ]}
              />
            )}
            {stand.curve.length > 0 ? (
              <SegmentedControl
                size="sm"
                label="Growth curve measure"
                value={choice}
                onChange={setMetric}
                options={[
                  { value: 'volume', label: 'Volume (m³/ha)' },
                  { value: 'age', label: 'Age (years)' },
                ]}
              />
            ) : (
              !overview && <p className="text-xs text-muted-foreground">Stand age (years)</p>
            )}
            {tiled && showGraph && values.length > 0 && (
              <div className="flex flex-wrap gap-x-3 gap-y-1" role="group" aria-label="Growth schedules">
                {series.map((line) => (
                  <button
                    key={line.id}
                    type="button"
                    className="inline-flex items-center gap-1.5 text-xs text-muted-foreground hover:text-foreground aria-pressed:font-semibold aria-pressed:text-foreground"
                    aria-pressed={line.id === shown.schedule}
                    onClick={() => setShown({ schedule: line.id })}
                  >
                    <span className="h-0.5 w-4 shrink-0 rounded" style={{ background: line.color }} />
                    {line.label}
                  </button>
                ))}
              </div>
            )}
            {values.length === 0 ? (
              <p className="text-xs text-muted-foreground">No observations cover these years.</p>
            ) : growthTable ? (
              <GrowthTable series={series} metric={choice} year={shown.year} compact={view === 'tables'} />
            ) : (
              <>
                <FigureMenu
                  build={() =>
                    plots.lines(
                      'Stand projection',
                      'Year',
                      choice === 'age' ? 'Years' : 'm³/ha',
                      series.map((s) => ({ name: s.label, color: s.color, points: s.points.map((p) => [p.x, p.y]) })),
                    )
                  }
                >
                  <ChartViewport
                    className={
                      view === 'graph'
                        ? 'h-[clamp(145px,calc(100cqh-6.5rem),850px)]'
                        : tiled
                          ? 'h-[clamp(190px,37cqh,460px)] [@container(min-width:55rem)]:h-[clamp(240px,calc(100cqh-11rem),600px)]'
                          : 'h-40'
                    }
                    initialHeight={160}
                  >
                    {(height) => (
                      <LineBandChart
                        key={choice}
                        label={
                          choice === 'age'
                            ? 'Stand age by schedule'
                            : 'Standing volume by schedule in cubic metres per hectare'
                        }
                        series={series}
                        height={height}
                        extent={[first, last, 0, Math.max(1, ...values) * 1.05]}
                        xAxis={{
                          ticks: periodYears(first).filter((_, i) => i % 2 === 0),
                          format: (x) => String(Math.round(x)),
                        }}
                        yAxis={{ width: 50 }}
                        highlightOnHover
                        renderTooltip={(p, s) => (
                          <>
                            {s.label} · {p.x}
                            <br />
                            {choice === 'age' ? `${p.y} years` : `${volumeLabel(p.y)} m³/ha`}
                          </>
                        )}
                      />
                    )}
                  </ChartViewport>
                </FigureMenu>
              </>
            )}
          </ToolSubsection>
        )}
        {(showTiming || showActivities || showHistory) && (
          <div className="min-w-0 space-y-3 border-t border-border/60 pt-2.5 first:border-t-0 first:pt-0 [@container(min-width:55rem)]:border-t-0 [@container(min-width:55rem)]:pt-0">
            {showTiming && (
              <ToolSubsection
                title="Treatment timing"
                help="Choose a schedule in the table to show it on the map. A cell shows the requested share of standing volume to remove. A dash means no treatment. Crossed-out percentages are deferred and contribute no cut in any year."
              >
                {dates.length === 0 ? (
                  <p className="text-xs text-muted-foreground">No activities scheduled for this block.</p>
                ) : (
                  <TableFrame
                    label="Treatment timing by year"
                    maxHeight={view === 'timing' ? 'max-h-[calc(100cqh-2rem)]' : 'max-h-56'}
                  >
                    <EngineeringTable compact rowHeaders selectedTone="primary" aria-label="Treatment timing by year">
                      <thead>
                        <tr>
                          <ColumnHeader label="Schedule" />
                          {dates.map((y) => (
                            <ColumnHeader key={y} label={String(y)} />
                          ))}
                        </tr>
                      </thead>
                      <tbody>
                        {forecasts.map(({ schedule, run, series }) => (
                          <tr key={schedule.id} aria-selected={schedule.id === shown.schedule}>
                            <th scope="row">
                              <TextButton
                                className="inline-flex items-center gap-1 text-2xs"
                                aria-pressed={schedule.id === shown.schedule}
                                onClick={() => setShown({ schedule: schedule.id })}
                              >
                                <span className="h-0.5 w-3 shrink-0" style={{ background: series.color }} />
                                {schedule.name}
                              </TextButton>
                            </th>
                            {dates.map((y) => {
                              const step = run?.steps.find((s) => s.year === y)
                              return (
                                <td key={y} title={run?.reason ?? step?.name}>
                                  {step ? (
                                    run?.reason ? (
                                      <span className="text-warning line-through">
                                        <span className="sr-only">Deferred </span>
                                        {step.removePercent}%
                                      </span>
                                    ) : (
                                      <span
                                        className={
                                          step.removePercent === 100
                                            ? 'font-semibold text-primary'
                                            : 'text-info-foreground'
                                        }
                                      >
                                        {step.removePercent}%
                                      </span>
                                    )
                                  ) : (
                                    '—'
                                  )}
                                </td>
                              )
                            })}
                          </tr>
                        ))}
                      </tbody>
                    </EngineeringTable>
                  </TableFrame>
                )}
              </ToolSubsection>
            )}
            {showActivities && active.run && !active.run.reason && (
              <ToolSubsection title={`${active.schedule.name} · Activities`}>
                <TableFrame label={active.schedule.name + ' activities'}>
                  <EngineeringTable compact rowHeaders aria-label={active.schedule.name + ' activities'}>
                    <thead>
                      <tr>
                        <ColumnHeader label="Activity" />
                        <ColumnHeader label="Year" />
                        <ColumnHeader label="Age" />
                        <ColumnHeader label="Removed" unit="m³/ha" />
                      </tr>
                    </thead>
                    <tbody>
                      {active.run.steps.map((s) => (
                        <tr key={s.year}>
                          <th scope="row">{s.name}</th>
                          <td>{s.year}</td>
                          <td>{s.age ?? '—'}</td>
                          <td>{volumeLabel(s.removed)}</td>
                        </tr>
                      ))}
                    </tbody>
                  </EngineeringTable>
                </TableFrame>
              </ToolSubsection>
            )}
            {view === 'activities' && !active.run && (
              <p className="text-xs text-muted-foreground">
                No activities scheduled for {block.name} under {active.schedule.name}.
              </p>
            )}
            {showHistory && stand && stand.history.length > 0 && (
              <ToolSubsection title="Stand history">
                <TableFrame
                  label="Recorded events"
                  maxHeight={view === 'history' ? 'max-h-[calc(100cqh-2rem)]' : 'max-h-40'}
                >
                  <EngineeringTable compact rowHeaders variant="text" aria-label="Stand history">
                    <thead>
                      <tr>
                        <ColumnHeader label="Year" />
                        <ColumnHeader label="Event" />
                      </tr>
                    </thead>
                    <tbody>
                      {[...stand.history]
                        .sort((a, b) => a.year - b.year)
                        .map((e, i) => (
                          <tr key={i}>
                            <th scope="row">{e.year}</th>
                            <td>{e.note}</td>
                          </tr>
                        ))}
                    </tbody>
                  </EngineeringTable>
                </TableFrame>
              </ToolSubsection>
            )}
            {view === 'history' && !stand?.history.length && (
              <p className="text-xs text-muted-foreground">No stand history recorded for {block.name}.</p>
            )}
          </div>
        )}
      </div>
    </div>
  )
}

/** One row for each year in the plotted series, including gaps outside inventory coverage. */
function GrowthTable({
  series,
  year,
  metric,
  compact,
}: {
  series: { id: string; label: string; points: { x: number; y: number | null }[] }[]
  year: number
  metric: 'volume' | 'age'
  compact: boolean
}) {
  const label = metric === 'age' ? 'Stand age by year and schedule' : 'Standing volume by year and schedule'
  return (
    <TableFrame label={label} maxHeight={compact ? 'max-h-[clamp(10rem,32cqh,18rem)]' : 'max-h-[calc(100cqh-5rem)]'}>
      <EngineeringTable compact rowHeaders selectedTone="primary" aria-label={label}>
        <thead>
          <tr>
            <ColumnHeader label="Year" />
            {series.map((line) => (
              <ColumnHeader key={line.id} label={line.label} unit={metric === 'age' ? 'years' : 'm³/ha'} />
            ))}
          </tr>
        </thead>
        <tbody>
          {series[0].points.map(({ x }, i) => (
            <tr key={x} aria-selected={x === year}>
              <th scope="row">{x}</th>
              {series.map((line) => {
                const value = line.points[i].y
                return <td key={line.id}>{metric === 'age' ? (value ?? '—') : volumeLabel(value)}</td>
              })}
            </tr>
          ))}
        </tbody>
      </EngineeringTable>
    </TableFrame>
  )
}

function Alternatives({
  plan,
  block,
  shown,
  setShown,
  edit,
  placement,
}: ProjectionProps & Pick<StepProps, 'edit'> & { placement: StandPlacement }) {
  const [dialog, setDialog] = useState<'stand' | 'treatments' | null>(null)
  const active = plan.schedules.find((schedule) => schedule.id === shown.schedule) ?? plan.schedules[0]
  const close = () => setDialog(null)

  return (
    <>
      <div className="flex flex-wrap gap-1.5">
        <Button size="field" variant="outline" onClick={() => setDialog('stand')}>
          <Trees />
          {block.stand ? 'Edit inventory' : 'Add inventory'}
        </Button>
        <Button size="field" variant="outline" onClick={() => setDialog('treatments')}>
          <CalendarDays />
          Treatment package
        </Button>
      </div>
      <Projectable id={placement.slot}>
        <StandProjection tileView={placement.view} plan={plan} block={block} shown={shown} setShown={setShown} />
      </Projectable>
      {dialog === 'stand' && <StandEditor block={block} first={standWindow(plan).first} edit={edit} close={close} />}
      {dialog === 'treatments' && (
        <TreatmentEditor plan={plan} block={block} schedule={active} edit={edit} close={close} />
      )}
    </>
  )
}

export function StandSection({
  plan,
  edit,
  shown,
  setShown,
  selectedBlock,
  selectBlock,
  placement,
}: StepProps & { placement: StandPlacement }) {
  const [open, setOpen] = useState(false)
  const block = plan.blocks.find((b) => b.id === selectedBlock) ?? plan.blocks[0]
  if (!block) return null
  return (
    <ToolSection
      title="Stand dynamics"
      summary={block.name}
      actions={
        <Button
          size="xs"
          variant="ghost"
          onClick={() => {
            if (placement.tiled) setOpen(true)
            placement.toggle()
          }}
        >
          {placement.tiled ? <PanelLeft /> : <PanelsTopLeft />}
          {placement.tiled ? 'Show in sidebar' : 'Show as tile'}
        </Button>
      }
      open={open}
      onOpenChange={setOpen}
      data-testid="stand-dynamics"
      help="Compare stand growth across schedules. Add inventory for ages and volumes, or schedule linked treatments using timing alone. All shapes of a block share one stand."
    >
      {(open || placement.tiled) && (
        <>
          <SelectField label="Stand block" value={block.id} onValueChange={selectBlock}>
            {plan.blocks.map((b) => (
              <option key={b.id} value={b.id}>
                {b.name}
              </option>
            ))}
          </SelectField>
          {!block.stand && (
            <div className="text-xs font-medium">
              {plan.schedules.find((s) => s.id === shown.schedule)?.name} · {shown.year}
            </div>
          )}
          <Alternatives
            placement={placement}
            key={block.id}
            plan={plan}
            block={block}
            edit={edit}
            shown={shown}
            setShown={setShown}
          />
        </>
      )}
    </ToolSection>
  )
}

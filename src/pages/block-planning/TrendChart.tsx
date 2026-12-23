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
import { SignedColumns } from '@/components/ui/signed-columns'
import { TextButton } from '@/components/ui/text-button'
import { CLASS_NAMES, MAX_COLOURED_SCHEDULES, scheduleColour } from './colors'
import {
  closerThan,
  furthestClass,
  gapHa,
  gapWords,
  lastWithYoung,
  moreWords,
  otherSchedules,
  periodIn,
  samePatches,
  uncutSchedule,
  whyNoYoung,
  wholeUnit,
} from './targetReading'
import { CutYears } from './CutYears'
import { ReadyUnitOffer } from './ReadyUnitOffer'
import { publishedUnit } from './observations'
import {
  classHectares,
  FEW_PATCHES,
  hectaresFigure,
  lastYoung,
  TARGET_COLOUR,
  targetClasses,
  targetFigure,
  trendFigure,
  trendPanels,
  yearFigure,
  yearGroups,
  type TrendPoint,
  type TrendView,
} from './trendFigure'
import type { Period } from '../forest-patches/analysis'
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

const TREND_TITLES: Record<TrendView, string> = {
  targets: 'Over or under target',
  overall: 'Total gap from the targets',
  classes: 'Young forest by patch size',
}
/** A plan without its whole unit has one graph: hectares, which no target is held against. */
export const trendTitle = (plan: Plan, view: TrendView) => (wholeUnit(plan) ? TREND_TITLES[view] : TREND_TITLES.classes)
const MEANINGS: Record<TrendView, string> = {
  targets: 'One schedule: how far each patch size is over or under its target.',
  overall:
    'Every schedule: the four gaps added into one number. Zero is on target, lower is closer. PGMaps’ own measure.',
  classes: 'Every schedule: the share of young forest in each patch size.',
}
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
      width={300}
    >
      <div className="space-y-3 p-3">
        <SegmentedControl
          label="What to graph"
          size="sm"
          value={look.view}
          options={[
            { value: 'targets', label: 'Targets' },
            { value: 'overall', label: 'Total gap' },
            { value: 'classes', label: 'By patch size' },
          ]}
          onChange={(view) => setLook({ ...look, view })}
        />
        <p className="text-2xs text-muted-foreground">{MEANINGS[look.view]}</p>
        {look.view !== 'targets' && (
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
        )}
        {look.view !== 'targets' && look.form === 'bars' && (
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

/** What pressing something on the graph can put on the map. */
type Show = (next: { schedule?: string; year?: number }) => void

interface TargetProps {
  plan: Plan
  result: PlanAnalysis
  /** Whether `result` is for the plan as it stands. */
  settled: boolean
  year: number
  edit: (change: (plan: Plan) => Plan) => void
  onShow: Show
  /** The size class lit on the map, smallest first from 0. */
  sizeClass: number | null
  onSizeClass: (index: number | null) => void
}

/**
 * One schedule in the map's year, in words, then each size class period by period: over or under its
 * target once the whole unit's openings are loaded, and plain hectares until then. Each is set beside the
 * same year with no further harvest. Pressing a year moves the map, pressing a class lights its patches,
 * and pressing another schedule shows that one. The other schedules are named only where they differ.
 */
function TargetChart({ plan, result, settled, year, edit, onShow, sizeClass, onSizeClass }: TargetProps) {
  const unit = wholeUnit(plan)
  const { schedule, limit, classes } = unit
    ? targetClasses(result, uncutSchedule(plan)?.id)
    : classHectares(plan, result)
  const run = result.runs.find((r) => r.schedule === schedule)!
  const now = run.periods.find((p) => p.year === year)!
  const name = plan.schedules.find((s) => s.id === schedule)?.name ?? schedule
  const uncut = uncutSchedule(plan)
  const without = uncut && uncut.id !== schedule ? periodIn(result, uncut.id, year) : undefined
  const furthest = furthestClass(now)
  const largest = now.classes.reduce((best, c, i) => (c.ha > now.classes[best].ha ? i : best), 0)
  const spoken = sizeClass ?? (unit ? furthest : largest) ?? 0
  const { same, different, uncut: early } = otherSchedules(plan, result, schedule, year)
  // Years after the last young forest have nothing to draw, so the graph ends there and says why.
  const last = lastWithYoung(run.periods)
  const ends = last < 0 ? null : run.periods[last].year
  const next = run.periods[last + 1]
  const empty = now.totalHa === 0
  const read = (period: Period, i: number) =>
    unit ? gapWords(gapHa(period, i)) : `${whole.format(period.classes[i].ha)} ha`
  const closer = without && furthest !== null ? closerThan(without, now, furthest) : null
  const published = unit ? null : publishedUnit(plan.area.district, plan.area.ndu)
  const measured = published?.observations.at(-1)
  return (
    <div
      className="flex min-h-0 flex-1 flex-col gap-3 overflow-auto p-2 [container-type:inline-size]"
      data-testid="block-planning-trend"
    >
      <p className="text-sm text-foreground" role="status">
        {empty ? (
          <>
            {name} has no young forest in {year}.{' '}
            <span className="text-xs text-muted-foreground">{whyNoYoung(plan, schedule, year)}</span>
          </>
        ) : !unit ? (
          <>
            In {year}, {name} has <span className="font-semibold">{whole.format(now.totalHa)} ha</span> of young forest
            {without && uncut && `, ${moreWords(now.totalHa - without.totalHa)} ${uncut.name}`}.
          </>
        ) : furthest === null ? (
          `In ${year}, ${name} is on target in every patch size.`
        ) : (
          <>
            In {year}, {name} is furthest from target in {CLASS_NAMES[furthest].toLowerCase()} patches:{' '}
            <span className="font-semibold">{gapWords(gapHa(now, furthest))}</span>
            {closer !== null &&
              uncut &&
              (Math.abs(closer) < 0.05
                ? `, the same as ${uncut.name}`
                : `, ${closer > 0 ? 'closer' : 'farther'} than ${uncut.name}`)}
            .
          </>
        )}
        <InfoTip label={unit ? 'About over and under target' : 'About these hectares'}>
          {unit ? (
            <span className="block">
              The order gives each patch size a target share of the unit’s young forest, aged 0–20. Each bar is the
              share that year minus the target, in percentage points: above the line is over, below is under. Hectares
              are the same gap as an area of that year’s {whole.format(now.totalHa)} ha of young forest.
            </span>
          ) : (
            <span className="block">
              Each bar is the young forest, aged 0–20, in patches of that size. The order’s targets are shares of the
              whole reporting unit’s young forest, so they are compared only when all of the unit’s openings are loaded
              (Area step).
              {measured && ` The ${measured.year} shares are the Forest Practices Board’s.`}
            </span>
          )}
          {uncut && <span className="mt-1 block">The dark line on a bar is {uncut.name} in the same year.</span>}
          <span className="mt-1 block">
            Press a year to move the map to it, or a patch size to light its patches.
            {unit &&
              ' Paler bars are periods with three patches or fewer, where one opening can swing the result. The order asks for a trend toward the targets, not a pass in any one year.'}
          </span>
        </InfoTip>
      </p>
      {!unit && (
        <div className="-mt-2 space-y-2 text-xs text-muted-foreground">
          <p>
            {plan.baseline.length
              ? `This counts the ${plan.baseline.length} past openings loaded and this plan’s blocks, not the whole unit, so it is not compared with the unit’s targets.`
              : 'This counts only this plan’s blocks, not the whole unit, so it is not compared with the unit’s targets.'}
          </p>
          <ReadyUnitOffer plan={plan} />
          {measured && (
            <p>
              The whole unit in {measured.year}, with targets:{' '}
              {CLASS_NAMES.map(
                (label, i) =>
                  `${label.toLowerCase()} ${fine.format(measured.shares[i])}% (${fine.format(published!.target[i])}%)`,
              ).join(', ')}
              .
            </p>
          )}
        </div>
      )}
      {/* In a narrow pane the graph comes first, and the other schedules after it. */}
      <div className="-mt-2 text-xs text-muted-foreground empty:hidden [@container(max-width:28rem)]:order-1 [@container(max-width:28rem)]:mt-0">
        {plan.schedules.length > 1 && different.length === 0 && (
          <p>
            {early ? 'No block is cut yet, so every schedule is the same.' : `Every schedule is the same in ${year}.`}
          </p>
        )}
        {different.length > 0 && (
          <p className="flex flex-wrap items-baseline gap-x-3 gap-y-1">
            {!empty && <span>{CLASS_NAMES[spoken]} in the other schedules:</span>}
            {different.map((o) => (
              <span key={o.id}>
                {o.id === uncut?.id && (
                  <span aria-hidden className="mr-1.5 inline-block h-0.5 w-4 bg-foreground align-middle" />
                )}
                <TextButton className="touch:-mx-1.5" onClick={() => onShow({ schedule: o.id })}>
                  {o.name}
                </TextButton>{' '}
                {read(o.period, spoken)}
              </span>
            ))}
            {same.length > 0 && <span>{listed(same.map((o) => o.name))} the same</span>}
          </p>
        )}
      </div>
      {ends !== null && (
        <FigureMenu
          label={unit ? 'Over or under target' : 'Young forest by patch size'}
          build={() => (unit ? targetFigure(plan, result) : hectaresFigure(plan, result))}
          className="flex grow flex-col gap-3"
        >
          {classes.map((c, i) => {
            const at = now.classes[i]
            const change = without ? at.ha - without.classes[i].ha : 0
            return (
              <figure
                key={c.id}
                // The last also holds the years, so the four plots stay one height.
                className="flex min-h-24 flex-col gap-2"
                style={{ flex: `1 0 ${i === classes.length - 1 ? 7.4 : 6}rem` }}
              >
                <figcaption className="flex flex-wrap items-center justify-between gap-x-3 text-xs">
                  <TextButton
                    tone="muted"
                    aria-pressed={sizeClass === i}
                    title={sizeClass === i ? 'Show every patch size' : 'Light these patches on the map'}
                    className="-mx-1 px-1 aria-pressed:bg-muted touch:-my-1.5"
                    onClick={() => onSizeClass(sizeClass === i ? null : i)}
                  >
                    <span aria-hidden className="size-2.5 rounded-sm" style={{ backgroundColor: c.color }} />
                    <span className="text-foreground">{c.label}</span>
                    {unit && <span className="font-normal">target {fine.format(c.target)}%</span>}
                  </TextButton>
                  {!empty && (
                    <span className="tabular-nums">
                      {read(now, i)}
                      {unit ? (
                        <span className="hidden text-muted-foreground [@container(min-width:28rem)]:inline">
                          {' · '}
                          {at.ha > 0 ? `${whole.format(Math.abs(at.gapPoints ?? 0))} points` : 'no patches this size'}
                        </span>
                      ) : (
                        Math.abs(change) >= 0.5 && (
                          <span className="text-muted-foreground">
                            {' · '}
                            {whole.format(Math.abs(change))} {change > 0 ? 'more' : 'less'}
                          </span>
                        )
                      )}
                    </span>
                  )}
                </figcaption>
                <SignedColumns
                  className="flex-1"
                  columns={c.periods.slice(0, last + 1)}
                  limit={limit}
                  oneSided={!unit}
                  color={c.color}
                  marked={year}
                  onPick={(picked) => onShow({ year: picked })}
                  axis={i === classes.length - 1}
                  label={`${c.label}, ${unit ? 'over or under target' : 'hectares'}: ${c.periods
                    .slice(0, last + 1)
                    .map((p) => `${p.id} ${unit ? gapWords(p.value, 'points') : `${whole.format(p.value ?? 0)} ha`}`)
                    .join(', ')}`}
                />
              </figure>
            )
          })}
        </FigureMenu>
      )}
      {!empty && ends !== null && next && (
        <p className="order-2 text-2xs text-muted-foreground">
          No young forest after {ends}. {whyNoYoung(plan, schedule, next.year)}
        </p>
      )}
      {plan.blocks.length > 0 && uncut?.id !== schedule && (
        <div className="order-2 mx-1 shrink-0">
          <CutYears plan={plan} schedule={schedule} result={result} settled={settled} year={year} edit={edit} />
        </div>
      )}
    </div>
  )
}

/** The patch graphs: each class against its target (`TargetChart`), or every schedule beside the others. */
export function TrendChart({ look: { view, form }, plan, result, year, ...rest }: TargetProps & { look: TrendLook }) {
  const shared = { plan, result, year }
  return view === 'targets' || !wholeUnit(plan) ? (
    <TargetChart {...shared} {...rest} />
  ) : (
    <ScheduleTrends {...shared} view={view} form={form} />
  )
}

/**
 * Young forest under every schedule, read two ways and drawn two ways. **Overall** is the distance of
 * the whole distribution from Table 7 with the hectares behind it; **By patch size** is each class's
 * share against its target. Lines run over the projection, bars set the schedules side by side in
 * the year on the map. The distance is PGMaps' measure of the order's "trend toward" the targets
 * (`distributionDistance`), and says so: the order gives no combined score.
 */
function ScheduleTrends({
  plan,
  result,
  year,
  view,
  form,
}: {
  plan: Plan
  result: PlanAnalysis
  year: number
  view: Exclude<TrendView, 'targets'>
  form: TrendLook['form']
}) {
  const dark = useTheme().resolvedTheme === 'dark'
  const { years, panels, published, observedColour } = trendPanels(plan, result, dark, view)
  const ends = lastYoung(plan, result)
  // Bars for one year: schedules that match are drawn once, the one under review first.
  const { same, different } = otherSchedules(plan, result, plan.reviewSchedule, year)
  const reviewed = plan.schedules.find((s) => s.id === plan.reviewSchedule)?.name ?? ''
  const twins = [
    ...same.map((o) => ({ id: o.id, name: o.name, as: reviewed })),
    ...different.flatMap((o, i) => {
      const as = different.slice(0, i).find((d) => samePatches(d.period, o.period))
      return as ? [{ id: o.id, name: o.name, as: as.name }] : []
    }),
  ]
  const none = result.runs.every((run) => run.periods.every((p) => p.year !== year || p.totalHa === 0))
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
            <span>
              In {year}, the year on the map.
              {none
                ? ` No young forest in any schedule. ${whyNoYoung(plan, plan.reviewSchedule, year)}`
                : twins.length === plan.schedules.length - 1 && twins.length > 0
                  ? ' Every schedule is the same.'
                  : twins.map((t) => ` ${t.name} is the same as ${t.as}.`).join('')}
            </span>
            {tip}
          </p>
          <FigureMenu
            label={`Patches in ${year}`}
            build={() => yearFigure(plan, result, view, year)}
            className="space-y-4"
          >
            {(none ? [] : yearGroups(plan, result, dark, view, year)).map((group) => (
              <figure key={group.id}>
                <figcaption className="text-xs font-medium text-foreground">
                  {group.label}
                  {group.target !== undefined && (
                    <span className="font-normal text-muted-foreground"> · target {figure(group.target, '%')}</span>
                  )}
                </figcaption>
                <ul className="mt-1 space-y-1">
                  {group.bars
                    .filter((bar) => !twins.some((t) => t.id === bar.id))
                    .map((bar) => (
                      <MarkedBarRow
                        key={bar.id}
                        label={
                          <span className={bar.id === plan.reviewSchedule ? 'font-semibold' : ''}>{bar.label}</span>
                        }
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

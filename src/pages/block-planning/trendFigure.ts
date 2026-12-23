import type { XYDomain } from '@pgmaps/geo-toolkit/visualizations/react'
import { axisLabels, linePanel, panelsFigure } from '@/lib/analysisFigures'
import * as plots from '@/lib/plotExport'
import type { Period } from '../forest-patches/analysis'
import { periodDistance } from '../forest-patches/legalEvidence'
import { bins, table } from '../forest-patches/project'
import { CLASS_COLOURS, scheduleColour, sizeLabel } from './colors'
import { publishedUnit } from './observations'
import { periodYears, type Plan } from './plan'
import type { PlanAnalysis } from './planAnalysis'
import { uncutSchedule, wholeUnit } from './targetReading'

export const TARGET_COLOUR = '#6b6b67'
/** The Board's published figures: ink, not a schedule's colour, because they are not a schedule. */
const OBSERVED_LIGHT = '#2b2b29'
const OBSERVED_DARK = '#e4e4e0'
/**
 * With this many patches or fewer, one opening can swing a share from nothing to all of it. Such
 * periods are drawn as dots, never joined into a line. PGMaps' own cut-off: the order gives none.
 */
export const FEW_PATCHES = 3

export type TrendView = 'targets' | 'overall' | 'classes'
/** The views that draw a line or a bar for each schedule. */
type ScheduleView = Exclude<TrendView, 'targets'>
/** One value of a graph, with what is behind it. */
export interface TrendPoint {
  x: number
  y: number | null
  schedule: string
  ha?: number
  patches?: number
}
export interface TrendSeries {
  id: string
  label: string
  color: string
  strokeWidth: number
  points: TrendPoint[]
}
export interface TrendPanel {
  id: string
  label: string
  /** What the graph shows, for its axis and for people who cannot see it. */
  measure: string
  unit: string
  target?: number
  series: TrendSeries[]
  extent: XYDomain
}

/** Leaves a gap beside every period with few patches, so it stands as a dot. */
function dotted(points: readonly TrendPoint[]) {
  return points.flatMap((p, i) => {
    const next = points[i + 1]
    const few = next && Math.min(p.patches ?? Infinity, next.patches ?? Infinity) <= FEW_PATCHES
    return few && p.y !== null && next.y !== null ? [p, { x: (p.x + next.x) / 2, y: null, schedule: p.schedule }] : [p]
  })
}

export function trendPanels(plan: Plan, result: PlanAnalysis, dark: boolean, view: ScheduleView) {
  const years = periodYears(plan.area.startYear)
  const names = Object.fromEntries(plan.schedules.map((s) => [s.id, s.name]))
  // The Board measured whole reporting units. Beside a few openings its figures would mislead.
  const published = wholeUnit(plan) ? publishedUnit(plan.area.district, plan.area.ndu) : undefined
  const observedColour = dark ? OBSERVED_DARK : OBSERVED_LIGHT
  const lines = (value: (p: Period) => number | null, join = false): TrendSeries[] =>
    result.runs
      .map((run, i) => {
        const points = run.periods.map((p) => ({
          x: p.year,
          y: value(p),
          schedule: run.schedule,
          ha: p.totalHa,
          patches: p.patches,
        }))
        return {
          id: run.schedule,
          label: names[run.schedule] ?? run.schedule,
          color: scheduleColour(i, dark),
          strokeWidth: run.schedule === plan.reviewSchedule ? 2.5 : 2,
          points: join ? points : dotted(points),
        }
      })
      // Last drawn is on top: schedules often share a value, and the one under review must show.
      .sort((a, b) => Number(a.id === plan.reviewSchedule) - Number(b.id === plan.reviewSchedule))
  const level = (id: string, label: string, color: string, y: number): TrendSeries => ({
    id,
    label,
    color,
    strokeWidth: 1,
    points: years.map((x) => ({ x, y, schedule: id })),
  })
  const from = (published && view === 'classes' ? Math.min(years[0], published.observations[0].year) : years[0]) - 1
  const extent = (high: number): XYDomain => [from, years.at(-1)! + 1, 0, high]
  const top = (series: readonly TrendSeries[], least: number) =>
    1.05 * Math.max(least, ...series.flatMap((s) => s.points.map((p) => p.y ?? 0)))

  let panels: TrendPanel[]
  if (view === 'overall') {
    const distance = lines(periodDistance)
    const area = lines((p) => p.totalHa, true)
    panels = [
      {
        id: 'distance',
        label: 'Distance from the targets',
        measure: 'Distance of the four patch classes from their targets, added',
        unit: 'points',
        series: distance,
        extent: extent(top(distance, 20)),
      },
      {
        id: 'area',
        label: 'Young forest',
        measure: 'Hectares of young forest',
        unit: 'ha',
        series: area,
        extent: extent(top(area, 1)),
      },
    ]
  } else
    panels = bins.map((bin, b) => {
      const target = result.runs[0]?.periods[0]?.classes[b]?.target
      return {
        id: bin,
        label: sizeLabel(b, table.labels[b]),
        measure: `Share of young forest in patches ${table.labels[b]}`,
        unit: '%',
        target,
        series: [
          ...(target === undefined ? [] : [level('target', 'Order target', TARGET_COLOUR, target)]),
          // Two inventories and two methods, so the Board's two years are dots and never joined.
          ...(published
            ? [
                {
                  id: 'published',
                  label: 'Published (Forest Practices Board)',
                  color: observedColour,
                  strokeWidth: 1.5,
                  points: published.observations.flatMap((o, i) => [
                    ...(i ? [{ x: o.year - 0.5, y: null, schedule: 'published' }] : []),
                    { x: o.year, y: o.shares[b], schedule: 'published' },
                  ]),
                },
              ]
            : []),
          ...lines((p) => p.classes[b].percent),
        ],
        // One scale for the four, so a share looks the same size in each. The room above 100 keeps a dot whole.
        extent: extent(104),
      }
    })
  return { panels, years, published, observedColour }
}

export interface TargetClass {
  id: string
  label: string
  target: number
  color: string
  /** `reference`: the same class in the schedule that cuts nothing. */
  periods: { id: number; value: number | null; faint: boolean; reference?: number | null }[]
}
/**
 * How far each size class is over or under its Table 7 share, in percentage points, for the schedule
 * on the map. A period with no young forest has no share, so it has no value here either.
 */
export function targetClasses(
  result: PlanAnalysis,
  uncut?: string,
): { schedule: string; limit: number; classes: TargetClass[] } {
  const run = result.runs.find((r) => r.schedule === result.shown.schedule) ?? result.runs[0]
  const without = uncut !== run.schedule ? result.runs.find((r) => r.schedule === uncut) : undefined
  const classes = bins.map((bin, b) => ({
    id: bin,
    label: sizeLabel(b, table.labels[b]),
    target: run.periods[0].classes[b].target,
    color: CLASS_COLOURS[bin],
    periods: run.periods.map((p, i) => ({
      id: p.year,
      value: p.classes[b].gapPoints,
      faint: p.patches <= FEW_PATCHES,
      reference: without?.periods[i].classes[b].gapPoints,
    })),
  }))
  // One scale for the four, in twenties, so a bar means the same in each.
  // Shares of a few last patches swing to near 100%, which would flatten every year that counts: they run off it.
  const all = classes.flatMap((c) => c.periods)
  const steady = all.filter((p) => !p.faint)
  const most = Math.max(20, ...(steady.length ? steady : all).map((p) => Math.abs(p.value ?? 0)))
  return { schedule: run.schedule, limit: Math.ceil(most / 20) * 20, classes }
}

export function targetFigure(plan: Plan, result: PlanAnalysis) {
  const { schedule, classes } = targetClasses(result)
  return plots.bars(
    `Over or under target by patch size · ${plan.schedules.find((s) => s.id === schedule)?.name ?? schedule}`,
    'Points over or under target',
    classes[0].periods.map((p) => p.id),
    classes.map((c) => ({
      name: `${c.label} · target ${c.target}%`,
      color: c.color,
      values: c.periods.map((p) => p.value),
    })),
    false,
    'Each class’s share of young forest (ages 0–20) minus its target in the order, in percentage points. A year with no bars has no young forest.',
  )
}

/** Hectares of young forest in each size class, for the schedule on the map: no share and no target. */
export function classHectares(plan: Plan, result: PlanAnalysis) {
  const { schedule, classes } = targetClasses(result)
  const run = result.runs.find((r) => r.schedule === schedule)!
  const uncut = uncutSchedule(plan)
  const without = uncut && uncut.id !== schedule ? result.runs.find((r) => r.schedule === uncut.id) : undefined
  const most = Math.max(
    10,
    ...[run, ...(without ? [without] : [])].flatMap((r) => r.periods.flatMap((p) => p.classes.map((c) => c.ha))),
  )
  const step = 10 ** Math.floor(Math.log10(most)) / 2
  return {
    schedule,
    limit: Math.ceil(most / step) * step,
    classes: classes.map((c, b) => ({
      ...c,
      periods: run.periods.map((p, i) => ({
        id: p.year,
        value: p.classes[b].ha,
        faint: false,
        reference: without?.periods[i].classes[b].ha,
      })),
    })),
  }
}

export function hectaresFigure(plan: Plan, result: PlanAnalysis) {
  const { schedule, classes } = classHectares(plan, result)
  return plots.bars(
    `Young forest by patch size · ${plan.schedules.find((s) => s.id === schedule)?.name ?? schedule}`,
    'Young forest (ha)',
    classes[0].periods.map((p) => p.id),
    classes.map((c) => ({ name: c.label, color: c.color, values: c.periods.map((p) => p.value) })),
    false,
    `Young forest aged 0–20, from the ${plan.baseline.length} past openings loaded and this plan’s blocks. Not the whole reporting unit, so not held to its targets.`,
  )
}

/** The last period each schedule still has young forest in, when it runs out before the end. */
export function lastYoung(plan: Plan, result: PlanAnalysis): { year: number; names: string[] }[] {
  const names = Object.fromEntries(plan.schedules.map((s) => [s.id, s.name]))
  const ends = new Map<number, string[]>()
  for (const run of result.runs) {
    const last = run.periods.map((p) => p.totalHa > 0).lastIndexOf(true)
    if (last < 0 || last === run.periods.length - 1) continue
    const { year } = run.periods[last]
    ends.set(year, [...(ends.get(year) ?? []), names[run.schedule] ?? run.schedule])
  }
  return [...ends].map(([year, names]) => ({ year, names })).sort((a, b) => a.year - b.year)
}

export function trendFigure(plan: Plan, result: PlanAnalysis, view: ScheduleView) {
  const { panels, years, published } = trendPanels(plan, result, false, view)
  const xs = [...years, ...(view === 'classes' ? (published?.observations.map((o) => o.year) ?? []) : [])]
  return panelsFigure(
    view === 'classes' ? 'Young forest by patch size' : 'Young forest patches against the targets',
    'Year',
    panels.map((p) => ({
      ...linePanel(
        p.label + (view === 'classes' && p.target === undefined ? ' · no target' : ''),
        view === 'classes' ? 'Share (%)' : p.unit,
        p.series.map((s) => ({ ...s, dashed: s.id === 'target' })),
      ),
      domain: [0, p.extent[3]] as const,
    })),
    { source: [plan.area.district, plan.area.ndu, 'pg-2005-buffer-v1'].join(' · '), ticks: axisLabels(xs, String, 9) },
    view === 'overall'
      ? 'Distance adds the four classes’ differences from Table 7, in percentage points. PGMaps’ measure, not a test in the order. Dots are periods with three patches or fewer.'
      : published
        ? 'Board observations are separate from projections. The 2018 figures used revised 2017 guidance. Dots are periods with three patches or fewer.'
        : 'Each class shows its own share of young forest (ages 0–20) by schedule. Dots are periods with three patches or fewer.',
  )
}

export interface YearBar {
  id: string
  label: string
  color: string
  value: number | null
  ha: number
  patches: number
}
export interface YearGroup {
  id: string
  label: string
  unit: string
  target?: number
  max: number
  bars: YearBar[]
}
/** The same figures for one year, each schedule beside the others in the plan's order. */
export function yearGroups(
  plan: Plan,
  result: PlanAnalysis,
  dark: boolean,
  view: ScheduleView,
  year: number,
): YearGroup[] {
  const order = new Map(plan.schedules.map((s, i) => [s.id, i]))
  return trendPanels(plan, result, dark, view).panels.map(({ id, label, unit, target, extent, series }) => ({
    id,
    label,
    unit,
    target,
    max: view === 'classes' ? 100 : extent[3],
    bars: series
      .filter((s) => order.has(s.id))
      .sort((a, b) => order.get(a.id)! - order.get(b.id)!)
      .map((s) => {
        const p = s.points.find((o) => o.x === year)
        return {
          id: s.id,
          label: s.label,
          color: s.color,
          value: p?.y ?? null,
          ha: p?.ha ?? 0,
          patches: p?.patches ?? 0,
        }
      }),
  }))
}

export function yearFigure(plan: Plan, result: PlanAnalysis, view: ScheduleView, year: number) {
  const groups = yearGroups(plan, result, false, view, year)
  // Points and hectares cannot share an axis, so the overall figure is the distance alone.
  const shown = view === 'classes' ? groups : groups.slice(0, 1)
  const series = shown[0].bars.map((bar, i) => ({
    name: bar.label,
    color: bar.color,
    values: shown.map((g) => g.bars[i].value),
  }))
  return view === 'classes'
    ? plots.bars(
        `Young forest by patch size in ${year}`,
        'Share (%)',
        shown.map((g) => g.label),
        [...series, { name: 'Order target', color: TARGET_COLOUR, values: shown.map((g) => g.target ?? null) }],
        false,
        'Share of young forest (ages 0–20) in each patch class, beside the order’s target.',
      )
    : plots.bars(
        `Distance from the patch targets in ${year}`,
        'Points',
        shown[0].bars.map((b) => b.label),
        [{ name: 'Distance', colors: shown[0].bars.map((b) => b.color), values: shown[0].bars.map((b) => b.value) }],
        false,
        'The four classes’ differences from Table 7, added. PGMaps’ measure, not a test in the order.',
      )
}

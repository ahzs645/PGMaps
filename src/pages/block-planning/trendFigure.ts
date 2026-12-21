import type { XYDomain } from '@pgmaps/geo-toolkit/visualizations/react'
import { axisLabels, linePanel, panelsFigure } from '@/lib/analysisFigures'
import { bins, table } from '../forest-patches/project'
import { scheduleColour } from './colors'
import { publishedUnit } from './observations'
import { periodYears, type Plan } from './plan'
import type { PlanAnalysis } from './planAnalysis'

export const TARGET_COLOUR = '#6b6b67'
/** The Board's published figures: ink, not a schedule's colour, because they are not a schedule. */
const OBSERVED_LIGHT = '#2b2b29'
const OBSERVED_DARK = '#e4e4e0'

export function trendPanels(plan: Plan, result: PlanAnalysis, dark: boolean) {
  const years = periodYears(plan.area.startYear)
  const names = Object.fromEntries(plan.schedules.map((s) => [s.id, s.name]))
  const published = publishedUnit(plan.area.district, plan.area.ndu)
  const observedColour = dark ? OBSERVED_DARK : OBSERVED_LIGHT
  const panels = bins.map((bin, b) => {
    const target = result.runs[0]?.periods[0]?.classes[b]?.target ?? null
    const series = result.runs.map((run, i) => ({
      id: run.schedule,
      label: names[run.schedule] ?? run.schedule,
      color: scheduleColour(i, dark),
      strokeWidth: run.schedule === plan.reviewSchedule ? 2.5 : 2,
      points: run.periods.map((p) => ({ x: p.year, y: p.classes[b].percent, schedule: run.schedule })),
    }))
    if (target !== null)
      series.push({
        id: 'target',
        label: 'Order target',
        color: TARGET_COLOUR,
        strokeWidth: 1,
        points: years.map((y) => ({ x: y, y: target, schedule: 'target' })),
      })
    // A separate series: the Board's two years are never joined to the projection's first period.
    if (published)
      series.push({
        id: 'published',
        label: 'Published (Forest Practices Board)',
        color: observedColour,
        strokeWidth: 1.5,
        points: published.observations.map((o) => ({ x: o.year, y: o.shares[b], schedule: 'published' })),
      })
    const ys = series.flatMap((s) => s.points.map((p) => p.y)).filter((v): v is number => v !== null)
    const high = Math.min(100, Math.max(10, ...ys) + 5)
    const first = published ? Math.min(years[0], published.observations[0].year) : years[0]
    const extent: XYDomain = [first - 1, years.at(-1)! + 1, 0, high]
    return { bin, label: table.labels[b], target, series, extent }
  })

  return { panels, years, published, observedColour }
}

export function trendFigure(plan: Plan, result: PlanAnalysis) {
  const { panels, years, published } = trendPanels(plan, result, false)
  const xs = [...years, ...(published?.observations.map((o) => o.year) ?? [])]
  return panelsFigure(
    'Young forest by patch size',
    'Year',
    panels.map((p) => ({
      ...linePanel(
        'Patches ' + p.label + (p.target === null ? ' · no target' : ''),
        'Share (%)',
        p.series.map((s) => ({ ...s, dashed: s.id === 'target' })),
      ),
      domain: [0, p.extent[3]] as const,
    })),
    { source: [plan.area.district, plan.area.ndu, 'pg-2005-buffer-v1'].join(' · '), ticks: axisLabels(xs, String, 9) },
    published
      ? 'Board observations are separate from projections. The 2018 figures used revised 2017 guidance.'
      : 'Each class shows its own share of young forest (ages 0–20) by schedule.',
  )
}

import { describe, it, expect } from 'vitest'
import { samplePlan } from './plan'
import { analyzePlan } from './planAnalysis'
import { FEW_PATCHES, lastYoung, trendFigure, trendPanels, yearFigure, yearGroups } from './trendFigure'
import { analysisArtwork } from '@/lib/reportFigure'

it('exports each patch class with the same years, targets and distinct Board observations as the active plan', () => {
  const plan = samplePlan()
  const result = analyzePlan(plan, { schedule: 'proposed', year: 2031 })
  const figure = trendFigure(plan, result, 'classes')
  const view = trendPanels(plan, result, false, 'classes')
  const { plots, svg } = analysisArtwork(figure)
  expect(plots).toHaveLength(4)
  expect(plots.every((p) => p.domain[0] === plots[0].domain[0] && p.domain[1] === plots[0].domain[1])).toBe(true)
  figure.panels.forEach((panel, i) => {
    expect(panel.series.map((s) => s.points)).toEqual(view.panels[i].series.map((s) => s.points))
    // Every period of every schedule is there. The gaps beside a few patches are drawn, not measured.
    result.runs.forEach((run, j) => {
      const drawn = view.panels[i].series.find((s) => s.id === run.schedule)!
      expect(panel.series.some((s) => s.points === drawn.points || s.name === drawn.label)).toBe(true)
      expect(drawn.points.filter((p) => p.ha !== undefined).map((p) => p.y)).toEqual(
        result.runs[j].periods.map((p) => p.classes[i].percent),
      )
    })
    if (view.panels[i].target !== undefined)
      expect(panel.series.find((s) => s.dashed)?.points[0].y).toBe(view.panels[i].target)
  })
  if (view.published) expect(svg).toContain('revised 2017 guidance')
})

describe('the graphs of young forest', () => {
  const plan = samplePlan()
  const result = analyzePlan(plan, { schedule: 'proposed', year: 2031 })
  const classes = trendPanels(plan, result, false, 'classes').panels
  it('draws the schedule under review last, in the colour its place in the plan gives it', () => {
    const overall = trendPanels(plan, result, false, 'overall').panels
    for (const { series } of [...classes, ...overall]) expect(series.at(-1)!.id).toBe(plan.reviewSchedule)
    const colours = (panel: (typeof classes)[number]) => new Map(panel.series.map((s) => [s.id, s.color]))
    for (const { id } of plan.schedules) expect(colours(overall[0]).get(id)).toBe(colours(classes[0]).get(id))
  })
  it('gives the four classes one scale, and joins no period with few patches', () => {
    expect(new Set(classes.map((p) => p.extent[3])).size).toBe(1)
    for (const { points } of classes.flatMap((p) => p.series))
      points.forEach((p, i) => {
        const next = points[i + 1]
        if (p.y === null || next?.y == null || p.patches === undefined) return
        expect(Math.min(p.patches, next.patches!)).toBeGreaterThan(FEW_PATCHES)
      })
  })
  it('sets the schedules side by side for one year, in the plan’s order', () => {
    const groups = yearGroups(plan, result, false, 'classes', 2031)
    expect(groups).toHaveLength(4)
    for (const g of groups) expect(g.bars.map((b) => b.id)).toEqual(plan.schedules.map((s) => s.id))
    const run = result.runs.find((r) => r.schedule === 'proposed')!
    const period = run.periods.find((p) => p.year === 2031)!
    expect(groups.map((g) => g.bars.find((b) => b.id === 'proposed')!.value)).toEqual(
      period.classes.map((c) => c.percent),
    )
    expect(yearFigure(plan, result, 'classes', 2031)).toBeTruthy()
    expect(yearFigure(plan, result, 'overall', 2031)).toBeTruthy()
  })
  it('names the last year with young forest only where it runs out', () => {
    for (const { year, names } of lastYoung(plan, result)) {
      const run = result.runs.find((r) => plan.schedules.find((s) => s.id === r.schedule)!.name === names[0])!
      expect(run.periods.filter((p) => p.year > year).every((p) => p.totalHa === 0)).toBe(true)
    }
  })
})

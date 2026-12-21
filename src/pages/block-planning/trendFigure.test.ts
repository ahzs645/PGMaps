import { it, expect } from 'vitest'
import { samplePlan } from './plan'
import { analyzePlan } from './planAnalysis'
import { trendFigure, trendPanels } from './trendFigure'
import { analysisArtwork } from '@/lib/reportFigure'

it('exports each patch class with the same years, targets and distinct Board observations as the active plan', () => {
  const plan = samplePlan()
  const result = analyzePlan(plan, { schedule: 'proposed', year: 2031 })
  const figure = trendFigure(plan, result)
  const view = trendPanels(plan, result, false)
  const { plots, svg } = analysisArtwork(figure)
  expect(plots).toHaveLength(4)
  expect(plots.every((p) => p.domain[0] === plots[0].domain[0] && p.domain[1] === plots[0].domain[1])).toBe(true)
  figure.panels.forEach((panel, i) => {
    expect(panel.series.map((s) => s.points)).toEqual(view.panels[i].series.map((s) => s.points))
    result.runs.forEach((run, j) => {
      expect(panel.series[j].points.map((p) => p.y)).toEqual(run.periods.map((p) => p.classes[i].percent))
    })
    if (view.panels[i].target !== null)
      expect(panel.series.find((s) => s.dashed)?.points[0].y).toBe(view.panels[i].target)
  })
  if (view.published) expect(svg).toContain('revised 2017 guidance')
})

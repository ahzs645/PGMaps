import { expect, it } from 'vitest'
import { defaultReportRecipe, runReport, reportChartIssue } from '@pgmaps/geo-toolkit/visualizations'
import { table } from '../forest-patches/project'
import { samplePlan } from './plan'
import { analyzePlan } from './planAnalysis'
import { planningReportData } from './reportData'

it('the schedule, class, eligibility, inventory and archive reports stay on the same selection', () => {
  const plan = samplePlan()
  const result = analyzePlan(plan, { schedule: plan.reviewSchedule, year: plan.area.startYear })
  const sets = planningReportData(plan, result)
  for (const dataset of sets) {
    const r = runReport(dataset, defaultReportRecipe(dataset))
    expect(r.rows.length, dataset.label).toBeGreaterThan(0)
    expect(reportChartIssue(r), dataset.label).toBeUndefined()
  }
  const byId = (id: string) => sets.find((d) => d.id === id)!
  expect(byId('history').rows).toHaveLength(96)
  const history = byId('history')
  expect(runReport(history, defaultReportRecipe(history)).pivot.rows.map((r) => r.label)).toEqual(table.labels)
  // The sample is two openings, not its whole unit: no target beside its shares.
  expect(byId('classes').fields.map((f) => f.key)).not.toContain('Target')
  const periods = byId('schedules')
  const report = runReport(periods, { ...defaultReportRecipe(periods), query: 'Year <= 2036' })
  expect(report.rows).toHaveLength(9)
  for (const record of report.rows) {
    const original = result.runs
      .find((r) => r.schedule === record.ScheduleId)!
      .periods.find((p) => p.year === record.Year)!
    expect(record.Area).toBe(original.totalHa)
    const groups = byId('classes').rows.filter((r) => r.ScheduleId === record.ScheduleId && r.Year === record.Year)
    expect(groups.reduce((n, r) => n + Number(r.Area), 0)).toBeCloseTo(original.totalHa, 6)
    if (original.totalHa === 0) expect(groups.every((g) => g.Share === null)).toBe(true)
  }
  expect(() => runReport(periods, { ...report.recipe, pivot: { ...report.recipe.pivot, aggregation: 'sum' } })).toThrow(
    /summed/,
  )
  expect(planningReportData(plan).map((d) => d.id)).not.toContain('schedules')
})

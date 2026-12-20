import { describe, expect, it } from 'vitest'
import { defaultReportRecipe, reportChartIssue, runReport } from '@pgmaps/geo-toolkit/visualizations'
import { projectCurrency } from './costPlaces/projectLocation'
import { analyzeRoad } from './engine'
import { createEngineeringDesign } from './engineeringTypes'
import { EMPTY_PROJECT_ISSUE, issueStamp } from './projectIssue'
import { REPORT_ORDER } from './reportContents'
import { createRoadReportSettings } from './reportSettings'
import { roadReportContext, roadReportData, transportReportData } from './roadReportData'
import { createDemoProject, demoTerrain } from './terrain'
import { evaluateTransport } from './transportPlan'

const project = createDemoProject()
const road = project.alignments[0]
road.engineering = createEngineeringDesign()
const analysis = analyzeRoad(road, demoTerrain, project.settings, project.context)
const datasets = roadReportData(project, road, analysis)
const get = (id: string) => datasets.find((d) => d.id === id)!

describe('custom road reports', () => {
  it('uses the covered cost, material and station records and keeps cumulative measures non-additive', () => {
    expect(get('road-costs').rows.reduce((n, r) => n + Number(r.Amount), 0)).toBeCloseTo(analysis.estimatedCost)
    expect(get('road-materials').rows).toHaveLength(analysis.engineering!.materials.length)
    const station = get('road-stations')
    expect(station.rows.map((r) => r.Chainage)).toEqual(analysis.stations.map((s) => s.chainage))
    expect(station.fields.find((f) => f.key === 'Mass')!.additive).toBe(false)
    expect(station.rows.map((r) => r.Grade)).toEqual(analysis.stations.map((s) => s.gradePercent))
    expect(get('road-summary').rows[0].Amount).toBe(analysis.estimatedCost)
  })
  it('honours the existing report section choices and ordering, keeping totals available', () => {
    const settings = createRoadReportSettings()
    settings.sectionOrder = [...REPORT_ORDER].reverse()
    settings.omittedSections = ['quantity-schedule']
    const read = () => roadReportData({ ...project, reportSettings: settings }, road, analysis).map((d) => d.id)
    expect(read()).toEqual(['road-stations', 'road-costs', 'road-materials', 'road-summary'])
    settings.omittedSections.push('engineering', 'station-schedule')
    expect(read()).toEqual(['road-summary'])
  })
  it('runs all default chart, pivot and table definitions against the same project', () => {
    const currency = projectCurrency(project.costLocation)
    const schedule = evaluateTransport(project, new Map([[road.id, analysis]]), {
      currency,
      endYear: 2031,
      roads: [{ roadId: road.id, year: 2029, upkeep: 120 }],
      mills: [{ name: 'Example', capacity: 1000 }],
      lots: [{ roadId: road.id, year: 2030, product: 'Pulp', volume: 400, rates: [8] }],
    })
    for (const data of [...datasets, ...transportReportData(schedule, currency)]) {
      const result = runReport(data, defaultReportRecipe(data))
      expect(result.rows.length).toBeGreaterThan(0)
      expect(reportChartIssue(result)).toBeUndefined()
      for (const row of result.rows) for (const f of data.fields) expect(row[f.key]).not.toBeUndefined()
    }
  })
  it('uses the issued road stamp and shows the coverage basis', () => {
    const context = roadReportContext(
      project,
      road,
      analysis,
      issueStamp({ ...EMPTY_PROJECT_ISSUE, preparedBy: 'A. Example', issuedOn: '2028-06-30', revision: '3' }),
    )
    expect(context).toContain('Rev 3 · Issued 2028-06-30 · Prepared by A. Example')
    expect(context).toContain('section coverage')
    expect(context).toContain(road.name)
  })
})

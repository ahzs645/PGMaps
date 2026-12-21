import { strFromU8, unzipSync } from 'fflate'
import { describe, expect, it } from 'vitest'
import { defaultReportRecipe, runReport, type ReportDataset } from '@pgmaps/geo-toolkit/visualizations'
import { nativePivot, reportCsv, reportDocument, reportWorkbook } from './reportFiles'

const data: ReportDataset = {
  id: 'sample',
  label: 'Inventory',
  fields: [
    { key: 'Region', label: 'Region', type: 'string' },
    { key: 'Year', label: 'Year', type: 'number', decimals: 0 },
    { key: 'Coverage', label: 'Cover', type: 'number', unit: '%', decimals: 1, additive: false },
  ],
  rows: [
    { Region: '=North', Year: 2031, Coverage: 12.5 },
    { Region: 'South', Year: 2031, Coverage: 0 },
    { Region: 'Hidden', Year: 2036, Coverage: null },
  ],
  chart: 'bars',
  pivot: { rows: ['Region'], columns: ['Year'], measure: 'Coverage', aggregation: 'single' },
}
const result = runReport(data, { ...defaultReportRecipe(data), query: 'Year = 2031' })
const input = { title: 'Example', day: '2031-01-01', result }

describe('report writer', () => {
  it('writes only the selection and genuine numeric percentages to the workbook', () => {
    const book = unzipSync(reportWorkbook(input))
    expect(strFromU8(book['xl/pivotCache/pivotCacheRecords1.xml'])).toContain('count="2"')
    expect(strFromU8(book['xl/pivotTables/pivotTable1.xml'])).toContain('rowGrandTotals="0"')
    expect(strFromU8(book['xl/worksheets/sheet1.xml'])).toContain('<v>0.125</v>')
    expect(strFromU8(book['xl/charts/chart1.xml'])).toContain('0.125')
    expect(strFromU8(book['xl/pivotCache/pivotCacheDefinition1.xml'])).not.toContain('Hidden')
    expect(reportCsv(result)).toContain("'=North")
    expect(reportCsv(result)).not.toContain('Hidden')
    expect(JSON.stringify(reportDocument(input))).toContain('12.5%')
  })
  it('uses a snapshot for a statistic that Excel cannot pivot and splits wide Word tables', () => {
    const dataset = {
      ...data,
      rows: Array.from({ length: 13 }, (_, i) => ({ Region: 'Sample', Year: 2031 + i, Coverage: i })),
    }
    const wide = runReport(dataset, { ...defaultReportRecipe(data), pivot: { ...data.pivot, aggregation: 'median' } })
    expect(nativePivot(wide)).toBeUndefined()
    const doc = reportDocument({ ...input, result: wide })
    expect(doc.sections[0].body.filter((b) => b.type === 'table')).toHaveLength(3)
  })
})

describe('editable planning figures', () => {
  it('exports only the filtered pivot and preserves 0 and percentage units', async () => {
    const { planningFigure } = await import('./planningFigure')
    const { figureFile, figureArtwork } = await import('@/lib/reportFigure')
    const chart = planningFigure(result, input.title)!
    const asset = JSON.parse(await (await figureFile(chart, 'json')).text())
    expect(asset.renderer).toBe('graph-kit')
    expect(asset.source.options.categories).toEqual(['=North', 'South'])
    expect(asset.source.options.yFormat).toBe('percent')
    expect(asset.source.series[0].points).toEqual([
      [0, 12.5],
      [1, 0],
    ])
    expect(JSON.stringify(asset)).not.toContain('Hidden')
    expect(figureArtwork(chart).svg).toContain('North')
    expect(figureArtwork(chart).height).toBeGreaterThan(0)
    for (const kind of ['none', 'stacked'] as const) {
      expect(planningFigure({ ...result, recipe: { ...result.recipe, chart: kind } }, 'Report')).toBeUndefined()
    }
  })
  it('keeps five-number summaries distinct from aggregate matrix cells', async () => {
    const { planningFigure } = await import('./planningFigure')
    const { figureFile, figureArtwork } = await import('@/lib/reportFigure')
    for (const kind of ['box', 'matrix'] as const) {
      const chart = planningFigure({ ...result, recipe: { ...result.recipe, chart: kind } }, 'Cover')!
      expect(chart.kind).toBe(kind)
      expect(figureArtwork(chart).svg).toContain('South')
      expect(await (await figureFile(chart, 'json')).text()).not.toContain('Hidden')
      if (chart.kind === 'box')
        expect(chart.boxes[1].summary).toEqual({ min: 0, q1: 0, median: 0, q3: 0, max: 0, n: 1 })
      if (chart.kind === 'matrix') expect(chart.cells).toEqual([[12.5], [0]])
    }
  })
  it('keeps CAD, line gaps and the disjoint stacking constraint', async () => {
    const { planningFigure } = await import('./planningFigure')
    const { figureArtwork } = await import('@/lib/reportFigure')
    const dataset = {
      ...data,
      fields: data.fields.map((f) => (f.key === 'Coverage' ? { ...f, additive: true, unit: 'CAD' } : f)),
      rows: [...data.rows, { Region: 'West', Year: 2031, Coverage: -5 }],
    }
    const recipe = defaultReportRecipe(dataset)
    recipe.pivot.aggregation = 'sum'
    const chart = planningFigure(runReport(dataset, { ...recipe, chart: 'stacked' }), 'Cost')!
    expect(chart.options).toMatchObject({ stacked: true, yFormat: 'currency' })
    expect(figureArtwork(chart).svg).toContain('$')
    const line = planningFigure(runReport(dataset, { ...recipe, chart: 'lines' }), 'Cost')!
    if (line.kind !== 'xy') throw Error('Expected line chart')
    expect(line.options.maxGap).toBe(1)
    expect(line.options.xTicks).toHaveLength(4)
    expect(line.series[0].points).toHaveLength(3)
  })
})

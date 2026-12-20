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

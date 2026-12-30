import { describe, expect, it } from 'vitest'
import { openFigure } from '../../../../vendor/graph-kit/src/editor'
import { analysisCsv, renderChartSvg } from '../../../../vendor/graph-kit/src/report'
import { historyChart, type HistoryOptions } from './historyChart'

const incidents: HistoryOptions = {
  year: 2023,
  series: [
    { year: 2022, primary: null, secondary: null },
    { year: 2023, primary: 81084.84, secondary: null },
  ],
  fires: true,
  fireSize: '100',
  perimeters: false,
  future: false,
  label: 'British Columbia',
  omitted: ['Lightning', 'Ignored query value'],
}
function exportHistory(input: HistoryOptions) {
  const source = historyChart(input)!.figure()
  const reopened = openFigure(JSON.stringify({ renderer: 'graph-kit', source }))
  expect(renderChartSvg(reopened)).toContain('<svg')
  return { source, csv: analysisCsv(source) }
}

describe('annual resource figures', () => {
  it('keeps the cause, threshold, source, units and selected year on a filtered report', () => {
    const { source, csv } = exportHistory(incidents)
    expect(csv).toContain('≥100 ha · Person, Unknown')
    expect(csv).not.toMatch(/Lightning|Ignored/)
    expect(csv).toContain('81084.84')
    expect(source.markers).toEqual([{ value: 2023, label: '2023' }])
    expect(source.panels[0].unit).toBe('ha')
    expect(source.options?.description).toContain('BC Wildfire Service')
    const perimeter = exportHistory({ ...incidents, perimeters: true, fireSize: 'over10', omitted: [] })
    expect(perimeter.csv).toContain('Perimeter records by year, >10 ha · All causes')
    expect(perimeter.source.options?.description).toContain('overlap')
  })

  it('hides an empty figure when all causes are excluded, preserving real zeroes', () => {
    const empty = { ...incidents, series: incidents.series.slice(0, 1), omitted: ['Person', 'Unknown', 'Lightning'] }
    expect(historyChart(empty)).toBeNull()
    expect(historyChart({ ...empty, series: [] })).toBeNull()
    const { source } = exportHistory({ ...incidents, series: incidents.series.map((s) => ({ ...s, primary: 0 })) })
    expect(source.panels[0].series).toHaveLength(1)
  })

  it('identifies the call and both bounds, including a fiscal year with no capacity yet', () => {
    const { source, csv } = exportHistory({
      ...incidents,
      year: 2027,
      fires: false,
      future: true,
      omitted: ['2025 call'],
      series: [
        { year: 2027, primary: 0, secondary: 0 },
        { year: 2028, primary: 110, secondary: 0 },
      ],
    })
    expect(source.markers).toEqual([{ value: 2027, label: 'FY2027' }])
    expect(source.panels[0].unit).toBe('MW')
    expect(csv).toContain('2024 call')
    expect(csv).not.toContain('2025 call')
    expect(csv).toContain('Early case')
    expect(csv).toContain('Late case')
  })

  it('retains a harvest sheet that has a treatment but no gross area', () => {
    const { csv } = exportHistory({
      ...incidents,
      fires: false,
      label: '093G',
      series: incidents.series.map((s) => ({ ...s, primary: null, secondary: 10 })),
    })
    expect(csv).toContain('First treatment area')
    expect(csv).toContain('093G')
    expect(csv).not.toContain('Person')
  })
})

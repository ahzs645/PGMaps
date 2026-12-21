import {
  reportChartIssue,
  reportDistribution,
  pivotAggregations,
  type ReportResult,
} from '@pgmaps/geo-toolkit/visualizations'
import { readXYChart, readAnalysis, type PortableFigure } from '@/lib/reportFigure'

/** Only the already filtered pivot can enter a chart file. Never include records, indices or subtotals. */
function planningData(result: ReportResult, title: string): PortableFigure | undefined {
  const { recipe, pivot, measure } = result
  if (recipe.chart === 'none' || reportChartIssue(result)) return
  const rows = pivot.rows.flatMap((row, i) => (row.subtotal ? [] : [{ i, label: row.label }]))

  if (recipe.chart === 'matrix' || recipe.chart === 'box') {
    const columns = pivot.columns.flatMap((col, j) =>
      col.subtotal ? [] : [{ j, label: result.columnHeading ? col.label : measure.label }],
    )
    if (!rows.length || !columns.length) return
    const meta = {
      version: 1,
      source: result.dataset.label.slice(0, 200),
      unit: [measure.label, measure.unit, recipe.chart === 'matrix' ? pivotAggregations[recipe.pivot.aggregation] : '']
        .filter(Boolean)
        .join(' · ')
        .slice(0, 200),
      options: {
        title: title.slice(0, 200),
        description: (result.rowHeading + ' · ' + result.rows.length + ' filtered records').slice(0, 200),
      },
    }
    if (recipe.chart === 'matrix')
      return readAnalysis({
        ...meta,
        kind: 'matrix',
        rows: rows.map((r) => r.label),
        columns: columns.map((c) => c.label),
        cells: rows.map(({ i }) => columns.map(({ j }) => pivot.cells[i][j].value)),
      })
    return readAnalysis({
      ...meta,
      kind: 'box',
      boxes: rows.flatMap(({ i, label }) =>
        columns.map(({ j, label: col }) => ({
          label: columns.length > 1 ? label + ' · ' + col : label,
          summary: reportDistribution(result, pivot.cells[i][j]),
        })),
      ),
    })
  }
  const series = pivot.columns.flatMap((col, j) => {
    if (col.subtotal) return []
    const points = rows.flatMap(({ i }, k) => {
      const y = pivot.cells[i][j].value
      return y == null ? [] : [[k, y]]
    })
    return points.length ? [{ name: result.columnHeading ? col.label : measure.label, points }] : []
  })
  if (!series.length) return
  const line = recipe.chart === 'lines'
  const unit = measure.unit
  const label = [measure.label, unit, pivotAggregations[recipe.pivot.aggregation]].filter(Boolean).join(' · ')
  const categories = rows.map((r) => r.label)
  if (
    categories.some((s) => !s.trim() || s.length > 200) ||
    new Set(categories).size !== categories.length ||
    series.some((s) => s.name.length > 200) ||
    result.rowHeading.length > 200 ||
    label.length > 200
  )
    return
  return readXYChart({
    version: 1,
    kind: 'xy',
    source: result.dataset.label.slice(0, 200),
    series,
    options: {
      width: 1100,
      height: 500,
      legend: series.length === 1 ? 'none' : 'bottom',
      grid: true,
      title: title.slice(0, 200),
      description: (label + ' by ' + result.rowHeading + '. ' + result.rows.length + ' filtered records.').slice(
        0,
        200,
      ),
      xLabel: result.rowHeading,
      yLabel: label,
      yFormat: unit === '%' ? 'percent' : unit === 'CAD' || unit === '$' ? 'currency' : 'number',
      ...(line
        ? {
            view: 'line',
            maxGap: 1,
            xMin: -0.5,
            xMax: categories.length - 0.5,
            xTicks: categories.map((label, value) => ({ label, value })),
          }
        : {
            view: 'bar',
            categories,
            stacked: recipe.chart === 'stacked',
            horizontal: categories.length > 10 || categories.some((s) => s.length > 14),
          }),
    },
  })
}

// A data label outside the portable format's limits must never disable native report functions.
export function planningFigure(result: ReportResult, title: string) {
  try {
    return planningData(result, title)
  } catch {
    return undefined
  }
}

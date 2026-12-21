import { reportChartIssue, pivotAggregations, type ReportResult } from '@pgmaps/geo-toolkit/visualizations'
import { readXYChart, type XYChart } from '@/lib/reportFigure'

/** Only the already filtered pivot can enter a chart file. Never include records, indices or subtotals. */
export function planningFigure(result: ReportResult, title: string): XYChart | undefined {
  const { recipe, pivot, measure } = result
  if (!['bars', 'lines', 'stacked'].includes(recipe.chart) || reportChartIssue(result)) return
  const rows = pivot.rows.flatMap((row, i) => (row.subtotal ? [] : [{ i, label: row.label }]))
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

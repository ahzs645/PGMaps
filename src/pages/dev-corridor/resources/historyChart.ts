import { sectionFigure, type Layer } from '@/lib/sectionLayout'
import { fireSizes, group, type Annual, type FireSize } from './model'

export interface HistoryOptions {
  series: Annual[]
  year: number
  label: string
  fires: boolean
  fireSize: FireSize
  perimeters: boolean
  future: boolean
  omitted: readonly string[]
}

/** Show the applied cause or call filters in both the report and the CSV panel name. */
function filters({ future, fires, omitted }: HistoryOptions) {
  const keys = future ? ['2024', '2025'] : fires ? ['Lightning', 'Person', 'Unknown'] : []
  if (!keys.length) return ''
  const included = keys.map((k) => group(k).group).filter((g) => !omitted.includes(g))
  return ' · ' + (included.length === keys.length ? (future ? 'Both calls' : 'All causes') : included.join(', '))
}

export function historyChart(options: HistoryOptions) {
  const { series, year, label, fires, fireSize, perimeters, future } = options
  if (!series.some((s) => Number.isFinite(s.primary) || (!fires && Number.isFinite(s.secondary)))) return null
  const title = future
    ? 'Possible cumulative capacity by fiscal year'
    : fires
      ? perimeters
        ? 'Perimeter records by year, ' + fireSizes[fireSize]
        : 'Fire area by year, incidents ' + fireSizes[fireSize]
      : 'Logged openings and first planting · ' + label
  const layers: Layer[] = [
    {
      kind: 'stems',
      color: fires ? '#ff8352' : '#ffc15c',
      print: '#984718',
      name: future ? 'Early case' : fires ? 'Reported area' : 'Gross area',
      size: future ? 14 : 3.5,
      points: series.map((s) => ({ x: s.year, y: s.primary })),
    },
  ]
  if (!fires)
    layers.push({
      kind: future ? 'stems' : 'line',
      color: '#54eabc',
      print: '#047857',
      name: future ? 'Late case' : 'First treatment area',
      size: future ? 7 : 1.7,
      points: series.map((s) => ({ x: s.year, y: s.secondary })),
    })
  const rules = [{ x: year, color: '#ffffff', size: 1.5, print: '#1f2937' }]
  return {
    title,
    layers,
    rules,
    figure: () =>
      sectionFigure({
        title: title + filters(options),
        description: future
          ? 'BC Hydro awards, assuming all selected projects proceed. Early and late cases use the 2024 eligibility window and the 2025 contract targets. Fiscal years end in March.'
          : fires
            ? perimeters
              ? 'BC Wildfire Service perimeter records. Published areas may overlap. One fire can have several records.'
              : 'Sum of reported areas for matching historical fires, BC Wildfire Service.'
            : 'RESULTS openings. Gross area and first treatment area are separate measures. 2026 is partial.',
        unit: future ? 'MW' : 'ha',
        xLabel: future ? 'Fiscal year ending March' : 'Year',
        layers,
        rules: rules.map((r) => ({ ...r, label: (future ? 'FY' : '') + year })),
      }),
  }
}

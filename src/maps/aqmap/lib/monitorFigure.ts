import { readXYChart, type XYChart } from '@/lib/reportFigure'
import { validateAb } from './comparisonData'
import { translate, type AqmapLocale } from './i18n'
import type { AqPlotPoint } from './plotData'

export type PlotMode = 'ts' | 'xy' | 'xy_cor'

/** Synthetic profiles and simulated comparisons are for the screen only. Use the original columns. */
export function monitorFigure(
  mode: PlotMode,
  source: 'endpoint' | 'fallback',
  name: string,
  points: AqPlotPoint[],
  locale: AqmapLocale,
): XYChart | undefined {
  if (source !== 'endpoint' || points.length > 50000) return
  const rows = points
    .map((p) => ({ ...p, time: Date.parse(p.date) }))
    .filter((p) => Number.isFinite(p.time) && Number.isFinite(p.pm25))
    .sort((a, b) => a.time - b.time)
  if (!rows.length) return
  const title = translate(
    mode === 'ts' ? 'popup.hourlyPm25' : mode === 'xy' ? 'plot.ab.title' : 'plot.fem.title',
    locale,
  )
  const base = { kind: 'xy', version: 1, source: name.slice(0, 200) }
  const options = { title: (name + ' · ' + title).slice(0, 200), width: 960, height: 450, grid: true }
  if (mode === 'ts') {
    const times = [...new Set(rows.map((p) => p.time))]
    const stride = Math.ceil(times.length / 6)
    const xTicks = times
      .filter((_, i) => i % stride === 0)
      .map((value) => ({ value, label: new Date(value).toISOString().slice(0, 16).replace('T', ' ') }))
    return readXYChart({
      ...base,
      options: {
        ...options,
        view: 'line',
        legend: 'none',
        xLabel: 'UTC',
        yLabel: 'PM2.5 (µg/m³)',
        maxGap: 90 * 60000,
        xTicks,
        description: options.title,
      },
      series: [{ name: 'PM2.5', color: '#0ea5e9', points: rows.map((p) => [p.time, p.pm25]) }],
    })
  }
  const ab = mode === 'xy'
  const series = ab
    ? [true, false].map((valid) => ({
        name: translate(valid ? 'plot.ab.valid' : 'plot.ab.invalid', locale),
        color: valid ? '#16a34a' : '#dc2626',
        points: rows.flatMap(({ a, b }) =>
          a !== undefined && b !== undefined && Number.isFinite(a) && Number.isFinite(b) && validateAb(a, b) === valid
            ? [[b, a]]
            : [],
        ),
      }))
    : (['raw', 'corrected'] as const).map((key) => ({
        name: translate(key === 'raw' ? 'plot.fem.raw' : 'plot.fem.corrected', locale),
        color: key === 'raw' ? '#f59e0b' : '#16a34a',
        points: rows.flatMap((p) =>
          Number.isFinite(p.raw) && Number.isFinite(p.corrected) && Number.isFinite(p.fem) ? [[p[key], p.fem]] : [],
        ),
      }))
  const measured = series.filter((s) => s.points.length)
  if (!measured.length || measured.reduce((n, s) => n + s.points.length, 0) > 50000) return
  return readXYChart({
    ...base,
    options: {
      ...options,
      view: 'scatter',
      legend: 'bottom',
      description: options.title,
      xLabel: translate(ab ? 'plot.ab.x' : 'plot.fem.x', locale),
      yLabel: translate(ab ? 'plot.ab.y' : 'plot.fem.y', locale),
    },
    series: measured,
  })
}

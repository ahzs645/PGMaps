import { linePanel, panelsFigure, axisLabels } from './analysisFigures'
import type { XYChart, Panel } from './reportFigure'

type Value = number | null | undefined
type Samples = readonly (readonly [number, Value])[]
type Data = { name: string; color?: string; values: readonly Value[] }
const clean = (n: Value) => (typeof n === 'number' && Number.isFinite(n) ? n : null)
const paint = (s?: string) => (s && /^#[0-9a-f]{6}$/i.test(s) ? s : undefined)
const short = (s: string) => Array.from(s).slice(0, 190).join('')

/** Keep source order, skip missing bars and preserve true zeros. */
export function bars(
  title: string,
  unit: string,
  labels: readonly (string | number)[],
  series: Data[],
  stacked = false,
  description?: string,
): XYChart {
  if (series.some((s) => s.values.length !== labels.length)) throw Error('The labels and observations do not match.')
  return {
    kind: 'xy',
    version: 1,
    options: {
      view: 'bar',
      title: short(title),
      width: 1000,
      height: 470,
      categories: labels.map((s) => short(String(s))),
      legend: series.length > 1 ? 'bottom' : 'none',
      grid: true,
      yLabel: unit,
      stacked,
      description: description && short(description),
      horizontal: labels.length > 10 && !stacked,
    },
    series: series
      .map((s) => ({
        name: short(s.name),
        color: paint(s.color),
        points: s.values.flatMap((v, i) => (clean(v) === null ? [] : [[i, v as number] as [number, number]])),
      }))
      .filter((s) => s.points.length),
  }
}

/** Dense schedules have numeric coordinates. Only the axis ticks are thinned. */
export function stackedTimeline(
  title: string,
  xLabel: string,
  unit: string,
  positions: readonly number[],
  series: Data[],
  tickIndices: readonly number[],
): XYChart {
  const chart = bars(title, unit, positions, series, true)
  delete chart.options.categories
  chart.options.xLabel = xLabel
  chart.options.xTicks = tickIndices.map((i) => ({ value: positions[i], label: String(positions[i]) }))
  for (const item of chart.series) item.points = item.points.map(([i, v]) => [positions[i], v])
  return chart
}

export function lines(
  title: string,
  xLabel: string,
  unit: string,
  series: { name: string; color?: string; points: Samples }[],
  format?: (x: number) => string,
  description?: string,
  references?: Panel['references'],
) {
  const data = series.map((s) => ({
    label: short(s.name),
    color: s.color,
    points: s.points
      .filter(([x]) => Number.isFinite(x))
      .map(([x, y]) => ({ x, y: clean(y) }))
      .sort((a, b) => a.x - b.x),
  }))
  return panelsFigure(
    short(title),
    xLabel,
    [{ ...linePanel(short(title), unit, data), references }],
    format
      ? {
          ticks: axisLabels(
            data.flatMap((s) => s.points.map((p) => p.x)),
            format,
          ),
        }
      : {},
    description && short(description),
  )
}

export function scatter(
  title: string,
  xLabel: string,
  yLabel: string,
  series: { name: string; color?: string; points: readonly { x: number; y: number }[] }[],
  description?: string,
): XYChart {
  return {
    kind: 'xy',
    version: 1,
    options: {
      title: short(title),
      xLabel: short(xLabel),
      yLabel: short(yLabel),
      view: 'scatter',
      width: 960,
      height: 540,
      legend: series.length > 1 ? 'bottom' : 'none',
      grid: true,
      description: description && short(description),
    },
    series: series
      .map((s) => ({
        name: short(s.name),
        color: paint(s.color),
        points: s.points
          .filter((p) => Number.isFinite(p.x) && Number.isFinite(p.y))
          .map((p) => [p.x, p.y] as [number, number]),
      }))
      .filter((s) => s.points.length),
  }
}

/** Label every observation, even when a dense ranking exceeds the bar renderer's limit. */
export function categories(title: string, unit: string, labels: readonly (number | string)[], series: Data[]) {
  const names = labels.map((x) => short(String(x)))
  if (names.length <= 64 && names.every((x) => x.trim()) && new Set(names).size === names.length) {
    const chart = bars(title, unit, names, series)
    chart.options.horizontal = labels.length > 12
    return chart
  }
  return panelsFigure(
    short(title),
    'Category',
    [
      {
        label: short(title),
        unit,
        series: series.map((s) => ({
          name: short(s.name),
          color: paint(s.color),
          marksOnly: true,
          points: s.values.map((v, x) => ({ x, y: clean(v), note: names[x] })),
        })),
      },
    ],
    {
      ticks: axisLabels(
        names.map((_, i) => i),
        (i) => names[i],
      ),
    },
  )
}

import type { PointForecast } from '../weather/pointForecast'

/** Pure GraphKit v1 data. Mobile does not load a second renderer or a browser export library. */
type Reading = number | null
type Point = { x: number; y: Reading; note?: string }
type Line = { name: string; points: Point[]; marksOnly?: boolean }
type Panel = { label: string; unit: string; series: Line[] }
function positions(xs: number[], labels: string[]) {
  const every = Math.max(1, Math.ceil((xs.length - 1) / 5))
  return xs.flatMap((value, i) => (i % every === 0 || i === xs.length - 1 ? [{ value, label: labels[i] }] : []))
}
function panels(
  title: string,
  xLabel: string,
  panels: Panel[],
  ticks?: { value: number; label: string }[],
  marker?: number,
) {
  return { kind: 'panels', version: 1, options: { title }, xLabel, panels, ticks, marker }
}
export function seriesFigure(
  title: string,
  unit: string,
  labels: string[],
  names: string[],
  rows: Reading[][],
  categorical: boolean | undefined,
  index: number,
) {
  const values = rows.map((row, i) => ({
    name: names[i] || 'Series ' + (i + 1),
    points: labels.map((note, x) => ({ x, y: row[x] ?? null, note })),
    marksOnly: !!categorical,
  }))
  if (categorical && labels.length <= 64 && labels.every((l) => l.trim()) && new Set(labels).size === labels.length) {
    return {
      kind: 'xy',
      version: 1,
      options: {
        title,
        width: 960,
        height: 480,
        view: 'bar',
        categories: labels,
        yLabel: unit,
        horizontal: labels.length > 10,
        legend: 'bottom',
      },
      series: values
        .map((s) => ({ name: s.name, points: s.points.flatMap(({ x, y }) => (y === null ? [] : [[x, y]])) }))
        .filter((s) => s.points.length),
    }
  }
  return panels(
    title,
    categorical ? 'Category' : 'Reading',
    [{ label: title, unit: unit || 'Value', series: values }],
    positions(
      labels.map((_, i) => i),
      labels,
    ),
    index,
  )
}
export function profileFigure(samples: number[], span: number, kind: 'relative' | 'elevation' | 'speed' = 'elevation') {
  const speed = kind === 'speed'
  const name = speed ? 'Speed' : kind === 'relative' ? 'Relative height' : 'Elevation'
  return panels(name, speed ? 'Time (s)' : 'Distance (m)', [
    {
      label: name,
      unit: speed ? 'm/s' : kind === 'relative' ? 'Relative' : 'm',
      series: [
        {
          name,
          points: samples.map((y, i) => ({
            x: ((span / (speed ? 1000 : 1)) * i) / Math.max(1, samples.length - 1),
            y,
          })),
        },
      ],
    },
  ])
}
export function forecastFigure({ hours, model }: PointForecast) {
  const line = (name: string, read: (h: PointForecast['hours'][number]) => Reading) => ({
    name,
    points: hours.map((h) => ({ x: h.at, y: read(h), note: h.time })),
  })
  const panelsToShow = [
    {
      label: 'Temperature',
      unit: '°C',
      series: [line('Air', (h) => h.temperature), line('Feels like', (h) => h.feelsLike)],
    },
    { label: 'Precipitation', unit: 'mm', series: [line('Precipitation', (h) => h.precipitation)] },
    { label: 'Snowfall', unit: 'cm', series: [line('Snowfall', (h) => h.snowfall)] },
    { label: 'Wind', unit: 'km/h', series: [line('Wind', (h) => h.wind), line('Gust', (h) => h.gusts)] },
    { label: 'Freezing level', unit: 'm', series: [line('Freezing level', (h) => h.freezingLevel)] },
  ].filter((p) => p.series.some((s) => s.points.some((point) => point.y !== null)))
  return panels(
    'Hourly forecast · ' + model,
    'Local time',
    panelsToShow,
    positions(
      hours.map((h) => h.at),
      hours.map((h) => h.time.replace('T', ' ')),
    ),
  )
}

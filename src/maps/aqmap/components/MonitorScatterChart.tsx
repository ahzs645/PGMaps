import { ScatterPlot } from '@pgmaps/geo-toolkit/visualizations/react'
import { useMemo } from 'react'
import type { AbPoint, PaFemPoint } from '../lib/comparisonData'
import { translate, type AqmapLocale } from '../lib/i18n'

const VALID_COLOR = '#16a34a'
const INVALID_COLOR = '#dc2626'
const RAW_COLOR = '#f59e0b'
const CORRECTED_COLOR = '#16a34a'

function niceMax(value: number): number {
  const padded = Math.max(value * 1.1, 10)
  const step = padded <= 30 ? 5 : padded <= 60 ? 10 : padded <= 150 ? 25 : 50
  return Math.ceil(padded / step) * step
}

function formatAxisTick(value: number): string {
  if (Math.abs(value) >= 1000) return `${Number((value / 1000).toFixed(1))}k`
  return `${Math.round(value)}`
}

function ScatterTooltip({
  point,
  locale,
  xLabel,
  yLabel,
}: {
  point: { x: number; y: number; series: string }
  locale: AqmapLocale
  xLabel: string
  yLabel: string
}) {
  const unit = translate('aqhi.unit', locale)
  return (
    <div className="rounded border border-gray-200 bg-white px-2.5 py-1.5 text-xs shadow-sm">
      {point.series && <div className="font-medium text-gray-900">{point.series}</div>}
      <div className="text-gray-600">
        {xLabel}: <b className="text-gray-900">{point.x.toFixed(1)}</b> {unit}
      </div>
      <div className="text-gray-600">
        {yLabel}: <b className="text-gray-900">{point.y.toFixed(1)}</b> {unit}
      </div>
    </div>
  )
}

export function MonitorScatterLegend({ mode, locale }: { mode: 'xy' | 'xy_cor'; locale: AqmapLocale }) {
  const items =
    mode === 'xy'
      ? [
          { name: translate('plot.ab.valid', locale), color: VALID_COLOR },
          { name: translate('plot.ab.invalid', locale), color: INVALID_COLOR },
        ]
      : [
          { name: translate('plot.fem.raw', locale), color: RAW_COLOR },
          { name: translate('plot.fem.corrected', locale), color: CORRECTED_COLOR },
        ]

  return (
    <div className="flex h-[22px] shrink-0 items-center justify-end gap-3 text-xs leading-none text-muted-foreground">
      {items.map((entry) => (
        <span key={entry.name} className="inline-flex items-center gap-1 whitespace-nowrap">
          <span className="size-2 rounded-full" style={{ backgroundColor: entry.color }} aria-hidden="true" />
          {entry.name}
        </span>
      ))}
    </div>
  )
}

export function MonitorScatterChart({
  mode,
  abPoints,
  paFemPoints,
  locale,
  height = 200,
  loading = false,
}: {
  mode: 'xy' | 'xy_cor'
  abPoints?: AbPoint[]
  paFemPoints?: PaFemPoint[]
  locale: AqmapLocale
  height?: number
  loading?: boolean
}) {
  const xLabel = mode === 'xy' ? translate('plot.ab.x', locale) : translate('plot.fem.x', locale)
  const yLabel = mode === 'xy' ? translate('plot.ab.y', locale) : translate('plot.fem.y', locale)

  const { axisMax, series } = useMemo(() => {
    if (mode === 'xy') {
      const points = abPoints ?? []
      const max = niceMax(points.reduce((n, p) => Math.max(n, p.a, p.b), 1))
      const valid = points
        .filter((point) => point.valid)
        .map((point) => ({ x: point.b, y: point.a, series: translate('plot.ab.valid', locale) }))
      const invalid = points
        .filter((point) => !point.valid)
        .map((point) => ({ x: point.b, y: point.a, series: translate('plot.ab.invalid', locale) }))
      return {
        axisMax: max,
        series: [
          { name: translate('plot.ab.valid', locale), color: VALID_COLOR, data: valid },
          { name: translate('plot.ab.invalid', locale), color: INVALID_COLOR, data: invalid },
        ],
      }
    }
    const points = paFemPoints ?? []
    const max = niceMax(points.reduce((n, p) => Math.max(n, p.raw, p.corrected, p.fem), 1))
    const raw = points.map((point) => ({ x: point.raw, y: point.fem, series: translate('plot.fem.raw', locale) }))
    const corrected = points.map((point) => ({
      x: point.corrected,
      y: point.fem,
      series: translate('plot.fem.corrected', locale),
    }))
    return {
      axisMax: max,
      series: [
        { name: translate('plot.fem.raw', locale), color: RAW_COLOR, data: raw },
        { name: translate('plot.fem.corrected', locale), color: CORRECTED_COLOR, data: corrected },
      ],
    }
  }, [mode, abPoints, paFemPoints, locale])
  const hasData = series.some((entry) => entry.data.length > 0)
  const label = mode === 'xy' ? translate('plot.ab.title', locale) : translate('plot.fem.title', locale)
  return (
    <div className="aqmap-plot relative overflow-hidden rounded border border-border bg-background" style={{ height }}>
      {loading || !hasData ? (
        <div className="flex h-full items-center justify-center px-3 text-center text-xs text-muted-foreground">
          {loading ? translate('plot.loading', locale) : translate('plot.noData', locale)}
        </div>
      ) : (
        <ScatterPlot
          key={mode}
          height={height - 2}
          label={label}
          series={series.map((item) => ({ color: item.color, points: item.data }))}
          extent={[0, axisMax, 0, axisMax]}
          identityLine
          radius={3}
          opacity={0.7}
          xAxis={{ label: xLabel, format: formatAxisTick }}
          yAxis={{ label: yLabel, width: 56, format: formatAxisTick }}
          renderTooltip={(point) => <ScatterTooltip point={point} locale={locale} xLabel={xLabel} yLabel={yLabel} />}
        />
      )}
    </div>
  )
}

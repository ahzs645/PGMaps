import { TimelinePlot } from '@pgmaps/geo-toolkit/visualizations/react'
import { useMemo } from 'react'
import type { AqPlotPoint } from '../lib/plotData'
import { getAqhiPlusColor } from '../lib/aqhiScale'
import type { AqmapLocale } from '../lib/i18n'
import { translate } from '../lib/i18n'

// AQHI+ risk-category band tints (Low / Moderate / High / Very High).
const AQHI_BANDS: Array<{ from: number; to: number; color: string }> = [
  { from: 0, to: 30, color: 'rgb(24 154 202 / 0.10)' },
  { from: 30, to: 60, color: 'rgb(255 204 46 / 0.12)' },
  { from: 60, to: 100, color: 'rgb(255 59 59 / 0.10)' },
  { from: 100, to: 600, color: 'rgb(101 2 5 / 0.10)' },
]

const AQHI_THRESHOLDS = [30, 60, 100]
const SERIES_COLOR = '#0ea5e9'

interface ChartPoint {
  time: number
  pm25: number
  label: string
}

function parseDate(value: string): number | null {
  if (!value) return null
  const direct = Date.parse(value)
  if (Number.isFinite(direct)) return direct
  const replaced = Date.parse(value.replace(' ', 'T'))
  return Number.isFinite(replaced) ? replaced : null
}

function formatTickLabel(value: number, locale: AqmapLocale): string {
  const date = new Date(value)
  return new Intl.DateTimeFormat(locale === 'fr' ? 'fr-CA' : 'en-CA', {
    month: 'short',
    day: '2-digit',
    hour: '2-digit',
    hour12: false,
  }).format(date)
}

function formatFullLabel(value: number, locale: AqmapLocale): string {
  const date = new Date(value)
  return new Intl.DateTimeFormat(locale === 'fr' ? 'fr-CA' : 'en-CA', {
    month: 'short',
    day: '2-digit',
    hour: '2-digit',
    minute: '2-digit',
    hour12: false,
    timeZoneName: 'short',
  }).format(date)
}

export function MonitorPlotChart({
  points,
  locale,
  loading,
  height = 220,
}: {
  points: AqPlotPoint[]
  locale: AqmapLocale
  loading?: boolean
  height?: number
}) {
  const data = useMemo<ChartPoint[]>(() => {
    return points
      .map((point) => {
        const time = parseDate(point.date)
        if (time === null) return null
        if (!Number.isFinite(point.pm25)) return null
        return {
          time,
          pm25: point.pm25,
          label: formatFullLabel(time, locale),
        }
      })
      .filter((value): value is ChartPoint => value !== null)
      .sort((left, right) => left.time - right.time)
  }, [points, locale])

  const yMax = useMemo(() => {
    const maxValue = data.reduce((max, point) => Math.max(max, point.pm25), 0)
    // Scale the axis to the actual data (with ~15% headroom) instead of always
    // showing the full 0–100 AQHI range, rounding up to a tidy step.
    const padded = Math.max(maxValue * 1.15, 10)
    const step = padded <= 30 ? 5 : padded <= 60 ? 10 : padded <= 150 ? 25 : 50
    return Math.ceil(padded / step) * step
  }, [data])

  if (loading || !data.length)
    return (
      <div className="flex items-center justify-center text-xs text-muted-foreground" style={{ height }}>
        {translate(loading ? 'plot.loading' : 'plot.noData', locale)}
      </div>
    )
  const latestPoint = data[data.length - 1]
  return (
    <div
      className="aqmap-plot relative overflow-hidden rounded border border-border bg-background"
      title={`${latestPoint.label}: ${latestPoint.pm25.toFixed(1)} µg m⁻³`}
    >
      <TimelinePlot
        height={height}
        label={`${translate('popup.hourlyPm25', locale)} ${latestPoint.pm25.toFixed(1)} ${translate('aqhi.unit', locale)}`}
        rows={data.map((p) => ({ x: p.time, pm25: p.pm25 }))}
        series={[
          {
            id: 'pm25',
            label: 'PM2.5',
            color: SERIES_COLOR,
            curve: 'monotone',
            strokeWidth: 2.5,
            radius: 2.2,
            gradient: true,
          },
        ]}
        xAxis={{ time: true, format: (v) => formatTickLabel(v, locale) }}
        yAxis={{ label: translate('plot.yAxis', locale), width: 50 }}
        yDomain={[0, yMax]}
        bands={AQHI_BANDS.filter((b) => b.from < yMax).map((b) => ({ ...b, id: String(b.from), opacity: 1 }))}
        references={AQHI_THRESHOLDS.filter((v) => v < yMax).map((v) => ({
          id: String(v),
          value: v,
          color: getAqhiPlusColor(v),
          label: '',
        }))}
        formatTooltipX={(v) => formatFullLabel(v, locale)}
        formatValue={(v) => v.toFixed(1) + ' µg m⁻³'}
      />
    </div>
  )
}

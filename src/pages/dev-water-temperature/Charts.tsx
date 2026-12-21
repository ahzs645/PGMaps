import { createPortal } from 'react-dom'
import * as plots from '@/lib/plotExport'
import { AnalysisFigureButton } from '@/components/AnalysisFigureButton'
import { linePanel, panelsFigure } from '@/lib/analysisFigures'
import { useMemo, type ComponentProps, type ReactNode } from 'react'
import { ticks } from 'd3'
import {
  ChartViewport,
  TimeSeriesChart as ToolkitTimeSeriesChart,
  LineBandChart,
  ScatterPlot,
  type XYDomain,
  type LineBandPoint,
  type LineBandSeries,
} from '@pgmaps/geo-toolkit/visualizations/react'
import { EmptyHint } from '@/components/ui/result-list'
import {
  isoDate,
  MONTHS,
  seasonalPoints,
  timestamp,
  type Aggregation,
  type ChartRow,
  type DateRange,
  type Series,
} from './data'

const temperatureTick = (value: number) => value.toLocaleString('en-CA', { maximumFractionDigits: 3 })
const dateLabel = (time: number) =>
  new Intl.DateTimeFormat('en-CA', { year: 'numeric', month: 'short', day: 'numeric', timeZone: 'UTC' }).format(time)
const monthLabel = (time: number) => new Intl.DateTimeFormat('en-CA', { month: 'short', timeZone: 'UTC' }).format(time)
const shortTime = new Intl.DateTimeFormat('en-CA', {
  day: 'numeric',
  month: 'short',
  hour: '2-digit',
  minute: '2-digit',
  hourCycle: 'h23',
  timeZone: 'UTC',
})
const shortDate = new Intl.DateTimeFormat('en-CA', { day: 'numeric', month: 'short', year: '2-digit', timeZone: 'UTC' })
const monthYear = new Intl.DateTimeFormat('en-CA', { year: '2-digit', month: 'short', timeZone: 'UTC' })
export function waterDateTicks(start: number, end: number) {
  const format = end - start < 3 * 86400000 ? shortTime : end - start < 180 * 86400000 ? shortDate : monthYear
  return (time: number) => format.format(time)
}

/** Keep the short vertical title in its own column. SVG keeps it in chart downloads too. */
function WaterAxis({ title, height, children }: { title?: string; height: number; children: ReactNode }) {
  if (!title) return <>{children}</>
  return (
    <div className="flex min-w-0">
      <svg width={18} height={height} className="shrink-0 text-muted-foreground" aria-hidden="true">
        <text
          transform="rotate(-90)"
          x={-height / 2}
          y={12}
          textAnchor="middle"
          fill="currentColor"
          fontSize={height < 115 ? 10 : 11}
        >
          {title}
        </text>
      </svg>
      <div className="min-w-0 flex-1">{children}</div>
    </div>
  )
}

// Dashboard chart slots use the entire measured height. Put their action in
// the panel toolbar so the button is reachable and excluded from SVG captures.
function FigureSlot({ target, children }: { target?: HTMLElement | null; children: ReactNode }) {
  return target === undefined ? children : target ? createPortal(children, target) : null
}

export function TimeSeriesChart({
  height = 330,
  yAxis,
  label = 'Time series',
  figureUnit,
  figureDescription,
  figureTimeZone = 'UTC',
  figureDate = (x: number) => new Date(x).toISOString().slice(0, 16).replace('T', ' '),
  figureAction,
  ...props
}: ComponentProps<typeof ToolkitTimeSeriesChart> & {
  figureUnit?: string
  figureDescription?: string
  figureTimeZone?: string
  figureDate?: (x: number) => string
  figureAction?: HTMLElement | null
}) {
  const plotHeight = props.rows.length && figureAction === undefined ? Math.max(100, height - 36) : height
  const title = props.rows.length ? yAxis?.label : undefined
  return (
    <>
      <WaterAxis height={plotHeight} title={title}>
        <ToolkitTimeSeriesChart
          {...props}
          xAxis={{ time: true, ...props.xAxis }}
          height={plotHeight}
          label={title ? `${label} (${title})` : label}
          yAxis={{ ...yAxis, label: undefined, width: yAxis?.width ?? 54 }}
        />
      </WaterAxis>
      {props.rows.length > 0 && (
        <FigureSlot target={figureAction}>
          <AnalysisFigureButton
            compact={figureAction !== undefined}
            label="Time series figure"
            build={() => {
              const range = props.range
              const data = props.rows.filter((r) => !range || (r.x >= range[0] && r.x <= range[1]))
              return plots.lines(
                label.split(';')[0],
                'Date (' + figureTimeZone + ')',
                figureUnit ?? title ?? '',
                props.series.map((t) => ({
                  name: t.label,
                  color: t.color,
                  points: data.map((r) => [r.x, r[t.id]] as const),
                })),
                figureDate,
                figureDescription,
                props.references,
              )
            }}
          />
        </FigureSlot>
      )}
    </>
  )
}

/** PG Maps owns dashboard sizing; the toolkit measures the available slot. */
export function ChartArea({ children, fullscreen }: { children: (height: number) => ReactNode; fullscreen: boolean }) {
  return (
    <ChartViewport
      className={
        fullscreen
          ? 'water-chart-area min-h-[100px] flex-1 basis-0'
          : 'water-chart-area h-[300px] min-h-[100px] lg:h-auto lg:flex-1 lg:basis-0'
      }
    >
      {children}
    </ChartViewport>
  )
}

export function TimeChart({
  figureAction,
  rows,
  series,
  range,
  onRange,
  aggregation = 'day',
  startMonth = 6,
  endMonth = 8,
  height = 330,
}: {
  figureAction?: HTMLElement | null
  rows: ChartRow[]
  series: Series[]
  range: DateRange
  onRange: (range: DateRange) => void
  aggregation?: Aggregation
  startMonth?: number
  endMonth?: number
  height?: number
}) {
  const points = useMemo(() => rows.map(({ time, ...values }) => ({ ...values, x: time })), [rows])
  const yDomain = useMemo(() => {
    let min = 0,
      max = 0
    const start = range ? timestamp(range[0]) : -Infinity
    const end = range ? timestamp(range[1]) : Infinity
    for (const row of rows) {
      if (row.time < start || row.time > end) continue
      for (const item of series) {
        const value = row[item.station.station_id]
        if (typeof value !== 'number' || !Number.isFinite(value)) continue
        min = Math.min(min, value)
        max = Math.max(max, value)
      }
    }
    return [Math.floor(min / 5) * 5, Math.max(5, Math.ceil(max / 5) * 5)] as const
  }, [rows, series, range])
  return (
    <TimeSeriesChart
      figureAction={figureAction}
      rows={points}
      series={series.map((item) => ({
        id: item.station.station_id,
        label: item.station.station_code,
        color: item.color,
      }))}
      range={range ? [timestamp(range[0]), timestamp(range[1])] : null}
      onRange={(value) => onRange(value ? [isoDate(value[0]), isoDate(value[1])] : null)}
      height={height}
      label={`Water temperature time series for ${series.length} stations; drag the chart or navigator to filter all plots`}
      xAxis={{
        format: waterDateTicks(
          range ? timestamp(range[0]) : (rows[0]?.time ?? 0),
          range ? timestamp(range[1]) : (rows.at(-1)?.time ?? 0),
        ),
      }}
      // Leave space between the lowest tick and the first date at the corner.
      yDomain={[yDomain[0] - (yDomain[1] - yDomain[0]) * 0.05, yDomain[1]]}
      yAxis={{
        label: aggregation === 'day' ? 'Water °C' : aggregation === 'month' ? 'Monthly mean °C' : 'Seasonal mean °C',
        format: temperatureTick,
        ticks: ticks(yDomain[0], yDomain[1], Math.max(2, Math.min(4, Math.floor((height - 76) / 30)))),
      }}
      showPoints={aggregation !== 'day'}
      formatTooltipX={(time) => {
        if (aggregation === 'day') return dateLabel(time)
        if (aggregation === 'month')
          return new Intl.DateTimeFormat('en-CA', { month: 'long', year: 'numeric', timeZone: 'UTC' }).format(time)
        const year = new Date(time).getUTCFullYear()
        return startMonth === endMonth
          ? `${MONTHS[startMonth - 1]} ${year}`
          : `${MONTHS[startMonth - 1]} ${year} – ${MONTHS[endMonth - 1]} ${year + (startMonth > endMonth ? 1 : 0)}`
      }}
      formatNavigatorX={isoDate}
      formatValue={(value) => `${value.toFixed(1)} °C`}
      empty={
        <EmptyHint>
          {series.length
            ? 'No observations in the selected season.'
            : 'Select a station on the map or in the list to compare temperatures.'}
        </EmptyHint>
      }
    />
  )
}

interface SeasonalPoint extends LineBandPoint {
  date?: string
}
function seasonLines(series: Series[], individual: boolean) {
  const lines: LineBandSeries<SeasonalPoint>[] = []
  let lower = 0,
    upper = 1
  for (const item of series) {
    const seasonal = seasonalPoints(item.data)
    for (const point of seasonal) {
      lower = Math.min(lower, Math.floor(point.range[0]))
      upper = Math.max(upper, Math.ceil(point.range[1]))
    }
    if (individual) {
      const years = new Map<string, SeasonalPoint[]>()
      for (const point of item.data) {
        const year = point.date.slice(0, 4),
          points = years.get(year) ?? []
        points.push({ x: timestamp(`2000${point.date.slice(4)}`), y: point.temp_c, date: point.date })
        years.set(year, points)
      }
      for (const [year, points] of years)
        lines.push({
          id: `${item.station.station_id}-${year}`,
          label: `${item.station.station_code} · ${year}`,
          color: item.color,
          points,
          strokeOpacity: 0.8,
          strokeWidth: 1,
        })
    } else
      lines.push({
        id: item.station.station_id,
        label: `${item.station.station_code} mean`,
        color: item.color,
        strokeOpacity: 0.8,
        strokeWidth: 1,
        points: seasonal.map((point) => ({
          x: point.time,
          y: point.mean,
          range: [point.range[0], point.range[1]] as const,
        })),
      })
  }
  // Keep the extreme curves inside the hover area and clear of the month labels.
  const padding = (upper - lower) * 0.04
  return {
    lines,
    extent: [Date.UTC(2000, 0, 1), Date.UTC(2000, 11, 31), lower - padding, upper + padding] as XYDomain,
  }
}
export function SeasonFigure({ series, individual, dates }: { series: Series[]; individual: boolean; dates: string }) {
  if (!series.some((item) => item.data.length)) return null
  return (
    <AnalysisFigureButton
      compact
      label="Water temperature figure"
      build={() => {
        const { lines, extent } = seasonLines(series, individual)
        const points = lines
          .filter((l) => l.points.length)
          .map((l) => ({
            ...l,
            points: l.points.map((p) => ({ ...p, note: p.date ?? new Date(p.x).toISOString().slice(5, 10) })),
          }))
        const groups = Array.from({ length: Math.ceil(points.length / 12) }, (_, i) =>
          linePanel(
            individual ? 'Station and year' : 'Calendar-day mean',
            '°C',
            points.slice(i * 12, i * 12 + 12),
            'Observed min–max',
          ),
        )
        return panelsFigure(
          'Water temperature',
          'Calendar date',
          groups,
          {
            domain: [extent[0], extent[1]],
            maxGap: 86400000,
            source: dates,
            ticks: Array.from({ length: 12 }, (_, i) => ({
              value: Date.UTC(2000, i, 1),
              label: monthLabel(Date.UTC(2000, i, 1)),
            })),
          },
          individual
            ? 'Individual years aligned by calendar date. Missing days are gaps.'
            : 'Observed minimum and maximum around the daily mean across years.',
        )
      }}
    />
  )
}
export function SeasonChart({
  series,
  individual,
  height = 270,
}: {
  series: Series[]
  individual: boolean
  height?: number
}) {
  const { lines, extent } = useMemo(() => seasonLines(series, individual), [series, individual])
  return (
    <WaterAxis height={height} title={lines.some((line) => line.points.length) ? '°C' : undefined}>
      <LineBandChart
        series={lines}
        highlightOnHover
        height={height}
        extent={extent}
        label={
          individual
            ? 'Water temperatures (°C) aligned by calendar date for individual years'
            : 'Calendar-day mean water temperature (°C) with observed minimum and maximum range'
        }
        xAxis={{ ticks: Array.from({ length: 12 }, (_, month) => Date.UTC(2000, month, 1)), format: monthLabel }}
        yAxis={{ format: temperatureTick }}
        empty={<EmptyHint>No water-temperature observations in this date range.</EmptyHint>}
        renderTooltip={(point, item) => (
          <>
            <div className="font-medium">{item.label}</div>
            <div>
              {point.date ??
                new Intl.DateTimeFormat('en-CA', { month: 'short', day: 'numeric', timeZone: 'UTC' }).format(point.x)}
            </div>
            <div>{Number(point.y).toFixed(1)} °C</div>
            {point.range && <div>Range {point.range.map((v) => v.toFixed(1)).join('–')} °C</div>}
          </>
        )}
      />
    </WaterAxis>
  )
}

export function AirWaterChart({
  figureAction,
  series,
  minimum,
  height = 250,
}: {
  series: Series[]
  minimum: number
  figureAction?: HTMLElement | null
  height?: number
}) {
  const { points, extent } = useMemo(() => {
    let xmin = Infinity,
      xmax = -Infinity,
      ymin = Infinity,
      ymax = -Infinity
    const points = series.map((item) => ({
      color: item.color,
      points: item.data.flatMap((point) => {
        if (point.temp_c === null || point.airtemp_c === null || point.airtemp_c < minimum) return []
        return [{ x: point.airtemp_c, y: point.temp_c, date: point.date, station: item.station.station_code }]
      }),
    }))
    for (const item of points)
      for (const point of item.points) {
        xmin = Math.min(xmin, point.x)
        xmax = Math.max(xmax, point.x)
        ymin = Math.min(ymin, point.y)
        ymax = Math.max(ymax, point.y)
      }
    const lowerX = Math.floor(xmin),
      lowerY = Math.floor(ymin)
    return {
      points,
      extent: [
        lowerX,
        Math.max(lowerX + 1, Math.ceil(xmax)),
        lowerY,
        Math.max(lowerY + 1, Math.ceil(ymax)),
      ] as XYDomain,
    }
  }, [series, minimum])
  return (
    <>
      {' '}
      <WaterAxis height={height} title={points.some((line) => line.points.length) ? 'Water °C' : undefined}>
        <ScatterPlot
          series={points}
          extent={extent}
          height={height}
          identityLine
          label="Daily mean air temperature versus water temperature (°C), with a one-to-one reference line"
          xAxis={{ label: 'Air temperature (°C)', format: temperatureTick }}
          yAxis={{ format: temperatureTick }}
          empty={
            <EmptyHint>No paired air/water observations match this date range and minimum air temperature.</EmptyHint>
          }
          renderTooltip={(point) => (
            <>
              <div className="font-medium">
                {point.station} · {point.date}
              </div>
              <div>
                Air {point.x.toFixed(1)} °C · Water {point.y.toFixed(1)} °C
              </div>
            </>
          )}
        />
      </WaterAxis>
      {points.some((s) => s.points.length) && (
        <FigureSlot target={figureAction}>
          <AnalysisFigureButton
            compact={figureAction !== undefined}
            label="Air and water figure"
            build={() =>
              plots.scatter(
                'Daily paired observations',
                'Air temperature (°C)',
                'Water temperature (°C)',
                points.map((s, i) => ({ ...s, name: series[i].station.station_code })),
                'Minimum air temperature (°C) · ' + minimum,
              )
            }
          />
        </FigureSlot>
      )}
    </>
  )
}

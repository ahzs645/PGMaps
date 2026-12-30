import { SizedChart } from '@pgmaps/geo-toolkit/visualizations/react'
import { area, line, precisionFixed, scaleLinear } from 'd3'
import { useId } from 'react'
import { formatNumber } from '@/lib/format'
import {
  displayValue,
  measureName,
  reading,
  timelineHours,
  validTime,
  type Measure,
  type PointSeries,
  type Units,
} from './measurements'

interface TraceProps {
  series: PointSeries
  comparison?: PointSeries
  label?: string
  compareLabel?: string
  field: Measure
  units: Units
  index: number
  onChange: (index: number) => void
}

const HEIGHT = 124
const TOP = 10
const BASE = HEIGHT - 24
const PRIMARY = 'var(--ws-accent)'
export const SECONDARY = 'var(--ws-amber)'

const timeTick = (time: number) => {
  const date = new Date(time).toISOString()
  // An hourly series from a fractional time zone can start off the UTC hour.
  return date.slice(5, 10) + ' ' + date.slice(11, date.slice(14, 16) === '00' ? 13 : 16) + 'Z'
}

/**
 * The map and single-point models both have a fixed time step. Use one slider
 * stop per frame so dragging, keyboard stepping and tapping all move the same
 * marker. A missing value breaks a path rather than bridging two model hours.
 */
export function WeatherTrace({ series, comparison, label, compareLabel, field, units, index, onChange }: TraceProps) {
  const gradient = useId()
  const hours = timelineHours(series, comparison)
  const last = hours.length - 1
  const values = series.hours.map((hour) => displayValue(field, hour[field], units))
  const compared = comparison?.hours.map((hour) => displayValue(field, hour[field], units)) ?? []
  const valid = [...values, ...compared].filter(Number.isFinite)
  if (!valid.length) return null
  const zeroBased = ['rain', 'precipitation', 'snow', 'cape', 'ivt'].includes(field)
  const anomaly = field === 'pressureAnomaly'
  // A zero anomaly means the selected forecast matches its historical reference.
  if (anomaly) valid.push(0)
  const low = zeroBased ? 0 : Math.min(...valid)
  const high = Math.max(...valid)
  const pad = high === low ? 0.5 : (high - low) * 0.05
  const signed = anomaly || field === 'temperature' || field === 'apparent' || field === 'freezing'
  const percent = field === 'cloud' || field === 'humidity'
  const lower = signed || low < 0 ? low - pad : Math.max(0, low - pad)
  const upper = percent && high <= 100 ? Math.min(100, high + pad) : high + pad
  const y = scaleLinear().domain([lower, upper]).range([BASE, TOP]).nice(3)
  const ticks = y.ticks(3)
  const digits = ticks.length > 1 ? Math.min(12, precisionFixed(ticks[1] - ticks[0])) : 3
  const tick = (value: number) => formatNumber(value, { maximumFractionDigits: digits })
  const left = Math.max(...ticks.map((v) => tick(v).length)) * 7 + 8
  const labelWidth = timeTick(hours[0].time).length * 7 + 4
  const selected = (data: PointSeries) => {
    const value = data.hours[index]?.[field]
    return Number.isFinite(value) ? reading(field, value, units) : 'No data'
  }
  const description = comparison
    ? (label ?? series.model) +
      ' ' +
      selected(series) +
      ' · ' +
      (compareLabel ?? comparison.model) +
      ' ' +
      selected(comparison)
    : selected(series)

  return (
    <SizedChart height={HEIGHT}>
      {(width) => {
        const end = width - 6
        const x = (i: number) => (last ? left + (i / last) * (end - left) : (left + end) / 2)
        const shape = line<number>()
          .defined(Number.isFinite)
          .x((_, i) => x(i))
          .y((v) => y(v))
        const fill = area<number>()
          .defined(Number.isFinite)
          .x((_, i) => x(i))
          .y0(anomaly ? y(0) : BASE)
          .y1((v) => y(v))
        const labels =
          last === 0 ? [0] : last < 2 || end - left < labelWidth * 3 ? [0, last] : [0, Math.floor(last / 2), last]
        return (
          <div className="relative rounded-md focus-within:ring-1 focus-within:ring-[var(--ws-accent)]">
            <svg width={width} height={HEIGHT} aria-hidden="true" fontSize="11" className="text-muted-foreground">
              <defs>
                <linearGradient id={gradient} x1="0" x2="0" y1="0" y2="1">
                  <stop offset="0" stopColor={PRIMARY} stopOpacity="0.3" />
                  <stop offset="1" stopColor={PRIMARY} stopOpacity="0.03" />
                </linearGradient>
              </defs>
              {ticks.map((v) => (
                <g key={v}>
                  <text x={left - 6} y={y(v) + 3} textAnchor="end" fill="currentColor">
                    {tick(v)}
                  </text>
                  <line x1={left} x2={end} y1={y(v)} y2={y(v)} stroke="var(--ws-line)" />
                </g>
              ))}
              {labels.map((i) => (
                <text
                  key={i}
                  x={x(i)}
                  y={HEIGHT - 5}
                  textAnchor={!last ? 'middle' : i === 0 ? 'start' : i === last ? 'end' : 'middle'}
                  fill="currentColor"
                >
                  {timeTick(hours[i].time)}
                </text>
              ))}
              <path d={fill(values) ?? ''} fill={'url(#' + gradient + ')'} />
              {anomaly && <line x1={left} x2={end} y1={y(0)} y2={y(0)} stroke="currentColor" />}
              <line x1={x(index)} x2={x(index)} y1={TOP} y2={BASE} stroke="currentColor" strokeDasharray="3 2" />
              {[values, compared].map((data, seriesIndex) => {
                const color = seriesIndex ? SECONDARY : PRIMARY
                return (
                  <g key={seriesIndex}>
                    <path
                      d={shape(data) ?? ''}
                      fill="none"
                      stroke={color}
                      strokeWidth={seriesIndex ? 1.5 : 2}
                      strokeDasharray={seriesIndex ? '5 2' : undefined}
                    />
                    {data.map(
                      (value, i) =>
                        Number.isFinite(value) &&
                        (index === i || (!Number.isFinite(data[i - 1]) && !Number.isFinite(data[i + 1]))) && (
                          <circle
                            key={i}
                            cx={x(i)}
                            cy={y(value)}
                            r={i === index ? 4 : 2}
                            fill={color}
                            stroke="var(--ws-panel)"
                          />
                        ),
                    )}
                  </g>
                )
              })}
            </svg>
            {last > 0 && (
              <input
                type="range"
                min={0}
                max={last}
                value={index}
                aria-label={measureName(field, series) + ' forecast time'}
                aria-valuetext={validTime(hours[index].time) + ' · ' + description}
                onChange={(event) => onChange(event.currentTarget.valueAsNumber)}
                className="absolute inset-y-0 m-0 h-full cursor-ew-resize opacity-0"
                style={{ left: left - 6, width: end - left + 12 }}
              />
            )}
          </div>
        )
      }}
    </SizedChart>
  )
}

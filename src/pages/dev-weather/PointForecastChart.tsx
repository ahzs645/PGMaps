import { AnalysisFigureButton } from '@/components/AnalysisFigureButton'
import { axisLabels, linePanel, panelsFigure } from '@/lib/analysisFigures'
import { LineBandChart, type XYDomain } from '@pgmaps/geo-toolkit/visualizations/react'
import { ticks } from 'd3'
import { useMemo } from 'react'
import {
  celsiusToFahrenheit,
  kmhToMph,
  metresToFeet,
  mmToInches,
  type TemperatureDisplay,
  type UnitSystem,
} from '@/lib/weather/forecastUnits'
import type { PointForecast, PointForecastHour } from '@/lib/weather/pointForecast'

type Point = { x: number; y: number | null }

const dayFormat = new Intl.DateTimeFormat('en-CA', { weekday: 'short', timeZone: 'UTC' })
const hourFormat = new Intl.DateTimeFormat('en-CA', {
  weekday: 'short',
  hour: 'numeric',
  minute: '2-digit',
  timeZone: 'UTC',
})

interface Panel {
  id: string
  title: string
  unit: string
  series: { id: string; label: string; color: string; strokeWidth?: number; strokeOpacity?: number; points: Point[] }[]
  extent: XYDomain
  /** Decimals a value is shown with. */
  digits: number
}

/**
 * A point's hourly forecast as small multiples on one time axis, each with its own scale (temperature and
 * feels-like, precipitation, snowfall where any falls, wind and gusts, the freezing level where the model has
 * one), drawn with the toolkit's `LineBandChart`. Times are the point's own local time, written as such.
 */
export function PointForecastChart({
  forecast,
  display,
  units,
}: {
  forecast: PointForecast
  display: TemperatureDisplay
  units: UnitSystem
}) {
  const panels = useMemo(() => buildPanels(forecast, display, units), [forecast, display, units])
  const hours = forecast.hours
  // The axis runs in the point's local clock: `time` read as if UTC, so labels need no time zone database.
  const midnights = hours.filter((hour) => hour.time.endsWith('T00:00')).map(localX)
  return (
    <div className="space-y-3" data-testid="point-forecast-chart">
      <AnalysisFigureButton
        label="Forecast figure"
        build={() => {
          // Use real instants to distinguish repeated local hours when the clocks change.
          const clock = new Map(hours.map((hour) => [hour.at, localX(hour)]))
          const location =
            Number.isFinite(forecast.latitude) && Number.isFinite(forecast.longitude)
              ? ` · ${forecast.latitude.toFixed(2)}, ${forecast.longitude.toFixed(2)}`
              : ''
          return panelsFigure(
            'Hourly forecast',
            'Local time · ' + forecast.timezone,
            panels.map((p) => ({
              ...linePanel(
                p.title,
                p.unit,
                p.series.map((s) => ({
                  ...s,
                  points: s.points.map((pt, i) => ({ x: hours[i].at, y: pt.y, note: hours[i].time })),
                })),
              ),
              domain: [p.extent[2], p.extent[3]] as const,
            })),
            {
              ticks: axisLabels([...clock.keys()], (v) => hourFormat.format(clock.get(v) ?? v)),
              source: `Open-Meteo · ${forecast.model}${location}`,
              maxGap: 3600000,
            },
            `Point forecast · ${hours[0].time} to ${hours[hours.length - 1].time} · ${forecast.timezone}. Each panel has its own units.`,
          )
        }}
      />
      {panels.map((panel) => (
        <figure key={panel.id} className="space-y-1">
          <figcaption className="flex items-baseline justify-between gap-2 text-xs font-medium">
            {panel.title}
            <span className="font-normal text-muted-foreground">{panel.unit}</span>
          </figcaption>
          {panel.series.length > 1 && (
            <ul className="flex flex-wrap gap-x-3 text-2xs text-muted-foreground" aria-label={`${panel.title} key`}>
              {panel.series.map((item) => (
                <li key={item.id} className="flex items-center gap-1">
                  <span
                    className="inline-block w-3 rounded"
                    style={{ background: item.color, height: (item.strokeWidth ?? 2) > 1.5 ? 2 : 1 }}
                    aria-hidden="true"
                  />
                  {item.label}
                </li>
              ))}
            </ul>
          )}
          <LineBandChart<Point>
            series={panel.series}
            height={120}
            extent={panel.extent}
            label={`${panel.title} at the point, hourly, in ${panel.unit}, ${forecast.timezone}`}
            xAxis={{ format: (value) => dayFormat.format(value), ticks: midnights }}
            yAxis={{ width: axisWidth(panel.extent) }}
            highlightOnHover
            renderTooltip={(point, series) => (
              <>
                <div className="font-medium">{hourFormat.format(point.x)}</div>
                <div>
                  {series.label}: {point.y === null ? 'none' : `${point.y.toFixed(panel.digits)} ${panel.unit}`}
                </div>
              </>
            )}
          />
        </figure>
      ))}
      <p className="text-2xs text-muted-foreground">
        Times are local at the point ({forecast.timezone}).
        {!forecast.hasFreezingLevel && ' This model gives no freezing level; GFS, ICON and Best match do.'}
      </p>
    </div>
  )
}

const localX = (hour: PointForecastHour) => Date.parse(hour.time + ':00Z')

/**
 * Room for a panel's height labels. The chart keeps 15 px of the axis under its plot and writes the labels at
 * 11 px, about 6.6 px a character: a fixed 44 px cut "0.25" mm or "1,600" m to ".25" and ",600" on a phone. The
 * ticks are the chart's own (d3's five), so the longest label is the one drawn.
 */
function axisWidth([, , low, high]: XYDomain) {
  const labels = ticks(low, high, 5).map((value) => value.toLocaleString('en-CA', { maximumFractionDigits: 3 }))
  return Math.max(44, Math.ceil(21 + 6.6 * Math.max(0, ...labels.map((label) => label.length))))
}

function buildPanels(forecast: PointForecast, display: TemperatureDisplay, units: UnitSystem): Panel[] {
  const imperial = units === 'imperial'
  const hours = forecast.hours
  const x0 = localX(hours[0])
  const x1 = localX(hours[hours.length - 1])
  const series = (pick: (hour: PointForecastHour) => number | null, convert: (value: number) => number) =>
    hours.map((hour) => {
      const value = pick(hour)
      return { x: localX(hour), y: value === null ? null : convert(value) }
    })
  // A quantity that cannot go below zero (rain, snow, wind) starts its axis at zero; the others get a margin.
  const extent = (lists: Point[][], zeroBased = false): XYDomain => {
    const values = lists.flat().flatMap((point) => (point.y === null ? [] : [point.y]))
    const low = values.length ? Math.min(...values) : 0
    const high = values.length ? Math.max(...values) : 1
    const span = Math.max(high - low, 1)
    return [x0, x1, zeroBased ? 0 : low - span * 0.08, high + span * 0.08]
  }
  const temperature = imperial ? celsiusToFahrenheit : (value: number) => value
  const air = series((hour) => hour.temperature, temperature)
  const feels = series((hour) => hour.feelsLike, temperature)
  const lead = display === 'feels-like'
  const panels: Panel[] = [
    {
      id: 'temperature',
      title: lead ? 'Feels like and air temperature' : 'Air temperature and feels like',
      unit: imperial ? '°F' : '°C',
      series: [
        {
          id: 'air',
          label: 'Air',
          color: '#b5471c',
          strokeWidth: lead ? 1.25 : 2.25,
          strokeOpacity: lead ? 0.6 : 1,
          points: air,
        },
        {
          id: 'feels',
          label: 'Feels like',
          color: '#6254ae',
          strokeWidth: lead ? 2.25 : 1.25,
          strokeOpacity: lead ? 1 : 0.6,
          points: feels,
        },
      ],
      extent: extent([air, feels]),
      digits: 0,
    },
  ]
  const rain = series((hour) => hour.precipitation, imperial ? mmToInches : (value) => value)
  panels.push({
    id: 'precipitation',
    title: 'Precipitation per hour (rain and snow as water)',
    unit: imperial ? 'in' : 'mm',
    series: [{ id: 'precipitation', label: 'Precipitation', color: '#1267ae', strokeWidth: 1.75, points: rain }],
    extent: extent([rain], true),
    digits: imperial ? 2 : 1,
  })
  if (hours.some((hour) => (hour.snowfall ?? 0) > 0)) {
    const snow = series((hour) => hour.snowfall, imperial ? (cm) => mmToInches(cm * 10) : (value) => value)
    panels.push({
      id: 'snowfall',
      title: 'Snowfall per hour',
      unit: imperial ? 'in' : 'cm',
      series: [{ id: 'snowfall', label: 'Snowfall', color: '#007d95', strokeWidth: 1.75, points: snow }],
      extent: extent([snow], true),
      digits: 1,
    })
  }
  const speed = imperial ? kmhToMph : (value: number) => value
  const wind = series((hour) => hour.wind, speed)
  const gusts = series((hour) => hour.gusts, speed)
  panels.push({
    id: 'wind',
    title: 'Wind and gusts at 10 m',
    unit: imperial ? 'mph' : 'km/h',
    series: [
      { id: 'wind', label: 'Wind', color: '#2f7d46', strokeWidth: 2, points: wind },
      { id: 'gusts', label: 'Gusts', color: '#8a6d00', strokeWidth: 1.25, strokeOpacity: 0.75, points: gusts },
    ],
    extent: extent([wind, gusts], true),
    digits: 0,
  })
  if (forecast.hasFreezingLevel) {
    const freezing = series((hour) => hour.freezingLevel, imperial ? metresToFeet : (value) => value)
    panels.push({
      id: 'freezing',
      title: 'Freezing level above sea level',
      unit: imperial ? 'ft' : 'm',
      series: [{ id: 'freezing', label: 'Freezing level', color: '#007d95', strokeWidth: 2, points: freezing }],
      extent: extent([freezing]),
      digits: 0,
    })
  }
  return panels
}

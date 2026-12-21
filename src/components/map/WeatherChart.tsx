import { useState, type PointerEvent } from 'react'
import type { PointForecast, PointForecastHour } from '@/lib/weather/pointForecast'
import {
  formatHeight,
  formatPrecipitation,
  formatSnowfall,
  formatTemperature,
  formatWind,
  type TemperatureDisplay,
  type UnitSystem,
} from '@/lib/weather/forecastUnits'

type Props = {
  forecast: PointForecast
  /** Which temperature leads: drawn solid and named first; the other is dashed. */
  display?: TemperatureDisplay
  units?: UnitSystem
  dark?: boolean
}

const WIDTH = 320
const LEFT = 8
const RIGHT = 8
const PANEL = 52
const GAP = 22

/**
 * A point's forecast as small panels on one time axis: temperature and feels-like, precipitation, snowfall where
 * any falls, wind and gusts, and the freezing level where the model has one. Each panel has its own scale, so no
 * axis mixes units. Plain SVG with no chart library, so
 * PGMaps Field draws it in an Expo DOM view (`WeatherChartDOM`) the way it draws `TrailProfile`. Press or drag to
 * read an hour.
 */
export function WeatherChart({ forecast, display = 'air', units = 'metric', dark }: Props) {
  const [cursor, setCursor] = useState<number>()
  const hours = forecast.hours
  const count = Math.max(1, hours.length - 1)
  const x = (i: number) => LEFT + (i * (WIDTH - LEFT - RIGHT)) / count
  const ink = dark ? '#d6dee8' : '#33475b'
  const muted = dark ? '#8fa0b3' : '#6b7c8f'
  const grid = dark ? '#3a4654' : '#dbe3ea'
  const colours = {
    air: dark ? '#ffb093' : '#b5471c',
    feels: dark ? '#c9c3ff' : '#6254ae',
    rain: dark ? '#79c5ff' : '#1267ae',
    snow: dark ? '#74e0f3' : '#007d95',
    wind: dark ? '#9fe0b0' : '#2f7d46',
    gust: dark ? '#e5d38a' : '#8a6d00',
    freezing: dark ? '#74e0f3' : '#007d95',
  }
  const panels = [
    { key: 'temperature', title: 'Temperature' },
    { key: 'precipitation', title: 'Precipitation' },
    ...(forecast.hours.some((hour) => (hour.snowfall ?? 0) > 0) ? [{ key: 'snowfall', title: 'Snowfall' }] : []),
    { key: 'wind', title: 'Wind' },
    ...(forecast.hasFreezingLevel ? [{ key: 'freezing', title: 'Freezing level' }] : []),
  ]
  const top = (index: number) => 14 + index * (PANEL + GAP)
  const height = top(panels.length) - GAP + 16

  /** A line through the values, broken where one is missing. */
  const line = (values: (number | null)[], low: number, high: number, panel: number) => {
    const span = high - low || 1
    let path = ''
    let open = false
    values.forEach((value, i) => {
      if (value === null) {
        open = false
        return
      }
      const y = top(panel) + PANEL - ((value - low) / span) * PANEL
      path += (open ? 'L' : 'M') + x(i).toFixed(1) + ' ' + y.toFixed(1)
      open = true
    })
    return path
  }
  const range = (values: (number | null)[], floor?: number) => {
    const real = values.filter((value): value is number => value !== null)
    const low = Math.min(floor ?? Infinity, ...real)
    const high = Math.max(...real)
    return real.length ? [low, high === low ? low + 1 : high] : [0, 1]
  }

  const air = hours.map((hour) => hour.temperature)
  const feels = hours.map((hour) => hour.feelsLike)
  const [tLow, tHigh] = range([...air, ...feels])
  const rain = hours.map((hour) => hour.precipitation)
  const snow = hours.map((hour) => hour.snowfall)
  const [, wetHigh] = range(rain, 0)
  const [, snowHigh] = range(snow, 0)
  const wind = hours.map((hour) => hour.wind)
  const gust = hours.map((hour) => hour.gusts)
  const [, windHigh] = range([...wind, ...gust], 0)
  const freezing = hours.map((hour) => hour.freezingLevel)
  const [fLow, fHigh] = range(freezing)

  const lead = display === 'feels-like' ? feels : air
  const second = display === 'feels-like' ? air : feels
  const leadColour = display === 'feels-like' ? colours.feels : colours.air
  const secondColour = display === 'feels-like' ? colours.air : colours.feels

  // Midnights, for day lines and their names.
  const days = hours.flatMap((hour, i) => (hour.time.endsWith('T00:00') && i > 0 ? [i] : []))
  const dayName = (hour: PointForecastHour) =>
    new Date(hour.time.slice(0, 10) + 'T12:00:00Z').toLocaleDateString('en-CA', { weekday: 'short', timeZone: 'UTC' })

  const hour = cursor === undefined ? undefined : hours[Math.round(cursor)]
  const readout = (panel: string) => {
    if (!hour) {
      switch (panel) {
        case 'temperature':
          return formatTemperature(tLow, units) + ' to ' + formatTemperature(tHigh, units)
        case 'precipitation':
          return 'up to ' + formatPrecipitation(wetHigh, units) + ' an hour'
        case 'snowfall':
          return 'up to ' + formatSnowfall(snowHigh, units) + ' an hour'
        case 'wind':
          return 'up to ' + formatWind(windHigh, units)
        default:
          return formatHeight(fLow, units) + ' to ' + formatHeight(fHigh, units)
      }
    }
    switch (panel) {
      case 'temperature':
        return display === 'feels-like'
          ? 'feels ' + formatTemperature(hour.feelsLike, units) + ' · air ' + formatTemperature(hour.temperature, units)
          : formatTemperature(hour.temperature, units) + ' · feels ' + formatTemperature(hour.feelsLike, units)
      case 'precipitation':
        return formatPrecipitation(hour.precipitation ?? 0, units)
      case 'snowfall':
        return formatSnowfall(hour.snowfall ?? 0, units)
      case 'wind':
        return formatWind(hour.wind, units) + ' · gusts ' + formatWind(hour.gusts, units)
      default:
        return formatHeight(hour.freezingLevel, units) || 'none'
    }
  }

  function point(event: PointerEvent<SVGSVGElement>) {
    const box = event.currentTarget.getBoundingClientRect()
    if (!box.width) return
    const at = (((event.clientX - box.left) * WIDTH) / box.width - LEFT) / (WIDTH - LEFT - RIGHT)
    setCursor(Math.max(0, Math.min(1, at)) * count)
  }
  const bar = (values: (number | null)[], panel: number, colour: string, high: number) =>
    values.map((value, i) =>
      value ? (
        <rect
          key={i}
          x={x(i) - 0.8}
          width={1.6}
          y={top(panel) + PANEL - (value / high) * PANEL}
          height={(value / high) * PANEL}
          fill={colour}
        />
      ) : null,
    )

  return (
    <div style={{ width: '100%', fontFamily: 'system-ui,sans-serif', color: ink, fontSize: 12 }}>
      <div style={{ display: 'flex', justifyContent: 'space-between', gap: 8 }}>
        <strong>
          {hour ? dayName(hour) + ' ' + hour.time.slice(11) : 'Next ' + Math.round(hours.length / 24) + ' days'}
        </strong>
        <span style={{ color: muted }}>{'Times ' + forecast.timezone}</span>
      </div>
      <svg
        viewBox={`0 0 ${WIDTH} ${height}`}
        width="100%"
        role="img"
        aria-label="Hourly forecast chart"
        style={{ display: 'block', touchAction: 'none', overflow: 'visible' }}
        onPointerDown={(event) => {
          event.currentTarget.setPointerCapture(event.pointerId)
          point(event)
        }}
        onPointerMove={(event) => {
          if (event.buttons || event.pointerType === 'mouse') point(event)
        }}
        onPointerLeave={() => setCursor(undefined)}
      >
        {panels.map((panel, index) => (
          <g key={panel.key}>
            <text x={LEFT} y={top(index) - 4} fill={ink} fontSize={10} fontWeight={600}>
              {panel.title}
            </text>
            <text x={WIDTH - RIGHT} y={top(index) - 4} fill={muted} fontSize={10} textAnchor="end">
              {readout(panel.key)}
            </text>
            <line x1={LEFT} x2={WIDTH - RIGHT} y1={top(index) + PANEL} y2={top(index) + PANEL} stroke={grid} />
            {days.map((i) => (
              <line key={i} x1={x(i)} x2={x(i)} y1={top(index)} y2={top(index) + PANEL} stroke={grid} />
            ))}
            {panel.key === 'temperature' && tLow < 0 && tHigh > 0 ? (
              <line
                x1={LEFT}
                x2={WIDTH - RIGHT}
                y1={top(index) + PANEL - ((0 - tLow) / (tHigh - tLow)) * PANEL}
                y2={top(index) + PANEL - ((0 - tLow) / (tHigh - tLow)) * PANEL}
                stroke={muted}
                strokeDasharray="2 3"
              />
            ) : null}
            {panel.key === 'temperature' ? (
              <>
                <path d={line(second, tLow, tHigh, index)} fill="none" stroke={secondColour} strokeDasharray="4 3" />
                <path d={line(lead, tLow, tHigh, index)} fill="none" stroke={leadColour} strokeWidth={2} />
              </>
            ) : null}
            {panel.key === 'precipitation' ? bar(rain, index, colours.rain, wetHigh) : null}
            {panel.key === 'snowfall' ? bar(snow, index, colours.snow, snowHigh) : null}
            {panel.key === 'wind' ? (
              <>
                <path d={line(gust, 0, windHigh, index)} fill="none" stroke={colours.gust} strokeDasharray="4 3" />
                <path d={line(wind, 0, windHigh, index)} fill="none" stroke={colours.wind} strokeWidth={2} />
              </>
            ) : null}
            {panel.key === 'freezing' ? (
              <path d={line(freezing, fLow, fHigh, index)} fill="none" stroke={colours.freezing} strokeWidth={2} />
            ) : null}
          </g>
        ))}
        {days.map((i) => (
          <text key={i} x={x(i) + 2} y={height - 4} fill={muted} fontSize={10}>
            {dayName(hours[i])}
          </text>
        ))}
        {cursor !== undefined ? (
          <line x1={x(cursor)} x2={x(cursor)} y1={8} y2={height - 14} stroke={ink} strokeWidth={1} />
        ) : null}
      </svg>
      <div style={{ display: 'flex', flexWrap: 'wrap', gap: 10, color: muted, fontSize: 11 }}>
        <span style={{ color: leadColour }}>━ {display === 'feels-like' ? 'Feels like' : 'Air'}</span>
        <span style={{ color: secondColour }}>┅ {display === 'feels-like' ? 'Air' : 'Feels like'}</span>
        <span style={{ color: colours.rain }}>▮ Rain and snow as water</span>
        <span style={{ color: colours.snow }}>▮ Snowfall</span>
        <span style={{ color: colours.wind }}>━ Wind</span>
        <span style={{ color: colours.gust }}>┅ Gusts</span>
        {!forecast.hasFreezingLevel ? <span>No freezing level in this model</span> : null}
      </div>
    </div>
  )
}

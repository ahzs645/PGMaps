import { DEFAULT_LOCALE, formatNumber } from '@/lib/format'
import { IVT_UNIT, type ForecastField, type WindLevel } from '../forecast/types'

export type Units = 'metric' | 'imperial'
export type Measure = ForecastField | 'freezing'
export type PointHour = Record<Measure, number> & { time: number; direction: number }
export interface PointSeries {
  model: string
  source: string
  sourceUrl: string
  kind: 'grid' | 'point'
  hours: PointHour[]
  level: WindLevel
  accumulationHours: number
  localTime?: (time: number) => string
}

/** Point models in one reply share their start and hourly cadence. Only their
 * tails differ, so an empty primary value need not hide the comparison. */
export function timelineHours(series: PointSeries, comparison?: PointSeries) {
  return comparison && comparison.hours.length > series.hours.length ? comparison.hours : series.hours
}

const temp = { unit: '°C', us: '°F', convert: (c: number) => c * 1.8 + 32, digits: 1 }
const speed = { unit: 'km/h', us: 'mph', convert: (v: number) => v / 1.609344, digits: 0 }
const pressure = { unit: 'hPa', digits: 1, us: 'inHg', usDigits: 2, convert: (p: number) => p / 33.863886667 }
const water = { unit: 'mm', us: 'in', convert: (mm: number) => mm / 25.4, digits: 1, usDigits: 2 }
const fraction = { unit: '%', digits: 0 }
interface Measurement {
  name: string
  unit: string
  digits: number
  us?: string
  usDigits?: number
  convert?: (value: number) => number
}

const measures: Record<Measure, Measurement> = {
  temperature: { name: 'Temperature', ...temp },
  apparent: { name: 'Feels like', ...temp },
  humidity: { name: 'Humidity', ...fraction },
  wind: { name: 'Wind', ...speed },
  gust: { name: 'Surface gusts', ...speed },
  pressure: { name: 'Sea level pressure', ...pressure },
  pressureAnomaly: { name: 'Pressure anomaly', ...pressure },
  ivt: { name: 'Vapour transport (IVT)', unit: IVT_UNIT, digits: 0 },
  precipitation: { name: 'Precipitation', ...water },
  rain: { name: 'Rain', ...water },
  snow: { name: 'Snowfall', ...water, unit: 'cm', convert: (cm) => cm / 2.54 },
  cloud: { name: 'Cloud cover', ...fraction },
  cape: { name: 'CAPE', unit: 'J/kg', digits: 0 },
  freezing: { name: 'Freezing level', unit: 'm', digits: 0, us: 'ft', convert: (m) => m / 0.3048 },
}
export const MEASURES = Object.keys(measures) as Measure[]

export const levelLabel = (level: WindLevel) => (level === 'surface' ? '10 m' : level + ' hPa')

/** Direct GFS has both quantities aloft. The Prince George replay only has humidity aloft. */
export function airAt2m(series: PointSeries, field: 'temperature' | 'humidity') {
  if (series.kind !== 'grid' || series.level === 'surface') return true
  return series.model !== 'gfs_native' && !(series.model === 'hrdps_replay' && field === 'humidity')
}

export function airLevelLabel(series: PointSeries, field: 'temperature' | 'humidity') {
  return airAt2m(series, field) ? '2 m' : levelLabel(series.level)
}

export function measureName(field: Measure, series: PointSeries) {
  if (field === 'wind') return 'Wind at ' + levelLabel(series.level)
  if (field === 'temperature' || field === 'humidity')
    return measures[field].name + ' at ' + airLevelLabel(series, field)
  if (field === 'precipitation' || field === 'snow' || field === 'rain') {
    return measures[field].name + ' · ' + series.accumulationHours + ' h'
  }
  return measures[field].name
}

export function displayValue(field: Measure, value: number, units: Units) {
  const convert = measures[field].convert
  return units === 'imperial' && convert ? convert(value) : value
}

export function reading(field: Measure, value: number, units: Units) {
  if (!Number.isFinite(value)) return '—'
  const measure = measures[field]
  const unit = units === 'imperial' && measure.us ? measure.us : measure.unit
  const digits = units === 'imperial' ? (measure.usDigits ?? measure.digits) : measure.digits
  const converted = displayValue(field, value, units)
  const rounded = Number(converted.toFixed(digits)) || 0
  const trace =
    converted > 0 && rounded === 0 && field !== 'temperature' && field !== 'apparent' && field !== 'pressureAnomaly'
  const label = trace ? '<' + 10 ** -digits : formatNumber(rounded, { maximumFractionDigits: digits })
  const sign = field === 'pressureAnomaly' && rounded > 0 ? '+' : ''
  return sign + label + (unit === '%' || unit.startsWith('°') ? '' : ' ') + unit
}

const FORMATTER = new Intl.DateTimeFormat(DEFAULT_LOCALE, {
  month: 'short',
  day: 'numeric',
  year: 'numeric',
  hour: '2-digit',
  minute: '2-digit',
  timeZone: 'UTC',
  hourCycle: 'h23',
})
export const validTime = (at: number) => FORMATTER.format(at) + ' UTC'

/** Meteorological bearing points at the origin of the wind, clockwise from north. */
export function windFrom(u: number, v: number) {
  return u === 0 && v === 0 ? NaN : ((Math.atan2(-u, -v) * 180) / Math.PI + 360) % 360
}

export function compass(direction: number) {
  if (!Number.isFinite(direction)) return '—'
  const labels = ['N', 'NE', 'E', 'SE', 'S', 'SW', 'W', 'NW']
  return labels[Math.round(direction / 45) % 8] + ' ' + (Math.round(direction) % 360) + '°'
}

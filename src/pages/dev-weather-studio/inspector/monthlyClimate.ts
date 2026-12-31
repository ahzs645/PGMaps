import { validPoint, type WeatherPoint } from './locations'
import { airAt2m, type PointSeries } from './measurements'

export const MONTHS = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec']
const fields = { T2M: 'C', T2M_MAX: 'C', T2M_MIN: 'C', RH2M: '%', WS10M: 'm/s' }
type Field = keyof typeof fields

export function climateUrl({ lat, lng }: WeatherPoint) {
  if (!validPoint(lat, lng)) throw Error('Invalid climate reference location')
  const params = new URLSearchParams({
    parameters: Object.keys(fields).join(','),
    community: 'AG',
    longitude: lng.toFixed(2),
    latitude: lat.toFixed(2),
    format: 'JSON',
    'time-standard': 'UTC',
    start: '1991',
    end: '2020',
  })
  return 'https://power.larc.nasa.gov/api/temporal/climatology/point?' + params
}

type PowerReply = {
  header?: { time_standard?: string; fill_value?: number; range?: string; sources?: string[] }
  properties?: { parameter?: Partial<Record<Field, Record<string, unknown>>> }
  parameters?: Partial<Record<Field, { units?: string }>>
}

export type ClimateMonth = { temperature: number; minimum: number; maximum: number; humidity: number; wind: number }

/** POWER supplies extrema across the climatology, distinct from mean daily highs and lows. */
export function readMonthlyClimate(payload: unknown): ClimateMonth[] {
  const data = payload as PowerReply | null
  const header = data?.header
  const values = data?.properties?.parameter
  if (
    !values ||
    header?.time_standard !== 'UTC' ||
    !header.sources?.includes('MERRA2') ||
    !/\b1991\b.*\b2020\b/.test(header.range ?? '')
  ) {
    throw Error('Unexpected NASA POWER reference period or source')
  }
  const months = MONTHS.map((name) => {
    const get = (field: Field) => {
      const value = values[field]?.[name.toUpperCase()]
      return data?.parameters?.[field]?.units === fields[field] &&
        typeof value === 'number' &&
        Number.isFinite(value) &&
        value !== -999 &&
        value !== header.fill_value
        ? value
        : NaN
    }
    return {
      temperature: get('T2M'),
      minimum: get('T2M_MIN'),
      maximum: get('T2M_MAX'),
      humidity: get('RH2M'),
      wind: get('WS10M') * 3.6,
    }
  })
  if (!months.some((month) => Object.values(month).some(Number.isFinite))) throw Error('No monthly climate readings')
  return months
}

/** Keep the UTC month for matching even when the forecast only samples upper levels. */
export function surfaceReference(series: PointSeries, index: number) {
  const hour = series.hours[index]
  if (!hour) return
  return {
    time: hour.time,
    temperature: airAt2m(series, 'temperature') ? hour.temperature : NaN,
    humidity: airAt2m(series, 'humidity') ? hour.humidity : NaN,
    wind: series.level === 'surface' ? hour.wind : NaN,
  }
}

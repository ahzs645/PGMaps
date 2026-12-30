/**
 * Surface observations: ECCC's SWOB real-time collection (api.weather.gc.ca, OGC API Features),
 * the hourly reports of MSC, NAV CANADA, BC Wildfire and partner stations. One hour of western
 * Canada is about 400 stations and 150 KB. A station often sends several records an hour, each
 * with part of the fields: they are merged here. Open Government Licence – Canada.
 *
 * DOM-free.
 */

export const SWOB_ITEMS = 'https://api.weather.gc.ca/collections/swob-realtime/items'
export const SWOB_CREDIT =
  'Environment and Climate Change Canada, SWOB real-time observations, Open Government Licence – Canada'
/** Read again this often: stations report on the hour, some again through it. */
export const OBSERVATIONS_REFRESH_MS = 10 * 60_000

/** The fields read, with SWOB's units: the API refuses a name it does not know. */
const FIELDS = {
  name: 'stn_nam-value',
  time: 'date_tm-value',
  provider: 'data_pvdr-value',
  temperature: 'air_temp',
  dewPoint: 'dwpt_temp',
  humidity: 'rel_hum',
  windSpeed: 'avg_wnd_spd_10m_pst10mts',
  windDirection: 'avg_wnd_dir_10m_pst10mts',
  windGust: 'max_wnd_spd_10m_pst10mts',
  precipitation: 'pcpn_amt_pst1hr',
  snowDepth: 'snw_dpth',
  pressure: 'mslp',
} as const

export const OBSERVATION_UNITS = {
  temperature: '°C',
  dewPoint: '°C',
  humidity: '%',
  windSpeed: 'km/h',
  windDirection: '°',
  windGust: 'km/h',
  precipitation: 'mm',
  snowDepth: 'cm',
  pressure: 'hPa',
} as const

export type ObservationValue = keyof typeof OBSERVATION_UNITS

export interface Observation {
  id: string
  name: string
  provider: string | null
  time: string
  longitude: number
  latitude: number
  values: Partial<Record<ObservationValue, number>>
}

/**
 * The hour to read: the last whole hour once most stations have sent it (20 minutes past), else the
 * one before.
 */
export function observationHour(now = Date.now()): string {
  const hour = 3_600_000
  const at = now % hour < 20 * 60_000 ? now - hour : now
  return new Date(Math.floor(at / hour) * hour).toISOString().replace('.000Z', 'Z')
}

export function observationsUrl(bbox: readonly [number, number, number, number], hour: string, limit = 2000): string {
  const params = new URLSearchParams({
    f: 'json',
    limit: String(limit),
    bbox: bbox.join(','),
    datetime: hour,
    properties: Object.values(FIELDS).join(','),
  })
  return `${SWOB_ITEMS}?${params.toString().replace(/%2C/g, ',')}`
}

interface SwobFeature {
  geometry?: { coordinates?: number[] } | null
  properties?: Record<string, unknown> | null
}

const numberOf = (value: unknown) => (typeof value === 'number' && Number.isFinite(value) ? value : undefined)

/**
 * One observation a station, its records merged (a later record's value wins where both have one). With `hour`,
 * only records for exactly that hour are read and a station that sent no value is left out: a reading shown on its
 * own must not mix hours.
 */
export function readObservations(answer: { features?: SwobFeature[] }, hour?: string): Observation[] {
  const stations = new Map<string, Observation>()
  const expected = hour === undefined ? null : Date.parse(hour)
  for (const feature of answer.features ?? []) {
    const [longitude, latitude] = feature.geometry?.coordinates ?? []
    const properties = feature.properties ?? {}
    const name = typeof properties[FIELDS.name] === 'string' ? (properties[FIELDS.name] as string).trim() : ''
    if (!name || !Number.isFinite(longitude) || !Number.isFinite(latitude)) continue
    const time = String(properties[FIELDS.time] ?? '')
    if (expected !== null && Date.parse(time) !== expected) continue
    const id = `${name}|${longitude.toFixed(3)}|${latitude.toFixed(3)}`
    const station = stations.get(id) ?? {
      id,
      name,
      provider: typeof properties[FIELDS.provider] === 'string' ? (properties[FIELDS.provider] as string) : null,
      time,
      longitude,
      latitude,
      values: {},
    }
    for (const key of Object.keys(OBSERVATION_UNITS) as ObservationValue[]) {
      const value = numberOf(properties[FIELDS[key]])
      if (value !== undefined) station.values[key] = value
    }
    stations.set(id, station)
  }
  const merged = [...stations.values()].sort((a, b) => a.name.localeCompare(b.name))
  return expected === null ? merged : merged.filter((station) => Object.keys(station.values).length > 0)
}

const COMPASS = ['N', 'NNE', 'NE', 'ENE', 'E', 'ESE', 'SE', 'SSE', 'S', 'SSW', 'SW', 'WSW', 'W', 'WNW', 'NW', 'NNW']

/** A wind direction in degrees as a compass point (where the wind blows from). */
export const compassPoint = (degrees: number) => COMPASS[Math.round((((degrees % 360) + 360) % 360) / 22.5) % 16]

/** A station's temperature for its map label: one decimal, or blank when it sent none. */
export const temperatureLabel = (observation: Observation) =>
  observation.values.temperature === undefined ? '' : `${observation.values.temperature.toFixed(1)}°`

/** Current conditions are independent of the replay, light preview and construction-year filter. */
import { aqhiIndex } from '@/lib/airQuality/aqhi'
import { AQHI_COLUMNS, STATION_COLUMNS, toArea, toStation } from '@/lib/airQuality/records'
import { readSource, STREAMS } from '@/lib/airQuality/source'
import { firesAround } from '@/lib/feeds/activeFires'
import { permitReport, type PermitSummary } from '@/lib/feeds/cityPermits'
import { earthquakesAround } from '@/lib/feeds/earthquakes'
import { feedFeatures, feedJson, isFinite, validTime } from '@/lib/feeds/feedJson'
import { haversineKm } from '@/lib/geo'
import type { FetchFn } from '@/lib/state/services'
import { cityForecastsUrl, readCityForecasts } from '@/lib/weather/cityForecasts'
import { currentModelUrl, readCurrentModel } from '@/lib/weather/currentModel'
import { msToKmh } from '@/lib/weather/forecastUnits'

const PG = { lat: 53.917, lng: -122.75 }
export const FIRE_KM = 100
export const QUAKE_KM = 300
export const QUAKE_DAYS = 30
export const OBSERVATION_MAX_AGE = 3 * 60 * 60_000

export type Reading =
  | {
      kind: 'weather'
      via: 'station' | 'eccc'
      temperature: number
      wind: number | null
      place: string
      at: number
    }
  | { kind: 'air'; index: number; at: number }
  | Awaited<ReturnType<typeof firesAround>>
  | Awaited<ReturnType<typeof earthquakesAround>>
  | PermitSummary

export type ReadingId = Reading['kind']
type Read = (fetch: FetchFn, signal: AbortSignal, now: number) => Promise<Reading>

// Both provincial files report fixed PST, including when PG civil time is UTC−7.
// Round-trip the source text to catch dates that Date.UTC rolled into another day.
function datedObservation(raw: string | undefined, at: number | null, now: number): at is number {
  if (!raw || !validTime(at, now)) return false
  const source = raw
    .trim()
    .replace(' ', 'T')
    .replace(/^(.*T\d\d:\d\d):00$/, '$1')
  return new Date(at - 8 * 3_600_000).toISOString().slice(0, 16) === source
}

/** Prefer the newest working local monitor. A blank thermometer cannot stand in for a 0 °C reading. */
const stationWeather: Read = async (fetch, signal, now) => {
  const rows = await readSource(STREAMS.stations, STATION_COLUMNS, fetch, signal)
  const candidates = rows.flatMap((row) => {
    const station = toStation(row)
    if (!station || station.city !== 'Prince George' || station.status !== 'ON') return []
    const { observed, values, units, latitude, longitude } = station
    if (!datedObservation(row.DATE_PST, observed, now) || !isFinite(values.TEMP) || units.TEMP !== 'Deg.C') return []
    const wind =
      isFinite(values.WSPD_SCLR) && values.WSPD_SCLR >= 0 && units.WSPD_SCLR === 'm/s'
        ? msToKmh(values.WSPD_SCLR)
        : null
    return [
      {
        at: observed,
        temperature: values.TEMP,
        wind,
        place: station.name,
        km: haversineKm(PG.lat, PG.lng, latitude, longitude),
      },
    ]
  })
  const current = candidates.sort((a, b) => b.at - a.at || a.km - b.km)[0]
  if (!current) throw Error('No Prince George station reported temperature.')
  const { at, temperature, wind, place } = current
  return { kind: 'weather', via: 'station', at, temperature, wind, place }
}

const cityWeather: Read = async (fetch, signal, now) => {
  const { data } = await feedJson(fetch, signal, cityForecastsUrl([-123.05, 53.7, -122.4, 54.1], 20))
  const current = readCityForecasts({ features: feedFeatures(data) }, now).find(
    ({ name }) => name === 'Prince George',
  )?.current
  // An unzoned timestamp would be interpreted in the viewer's own device time zone.
  const at = current?.time && /(?:Z|[+-]\d\d:?\d\d)$/i.test(current.time) ? Date.parse(current.time) : NaN
  if (!current || !isFinite(current.temperature) || !validTime(at, now)) throw Error('No current ECCC observation.')
  return {
    kind: 'weather',
    via: 'eccc',
    temperature: current.temperature,
    wind: current.windSpeed !== null && current.windSpeed >= 0 ? current.windSpeed : null,
    place: current.station || 'Prince George',
    at,
  }
}

/** A model estimate for the city centre, never the user's position. Only asked for by the reader's own click. */
export async function modelWeather(fetch: FetchFn, signal: AbortSignal, now: number) {
  const { data } = await feedJson(fetch, signal, currentModelUrl(PG))
  const current = readCurrentModel(data)
  if (!validTime(current.at, now)) throw Error('No model temperature with confirmed units and time.')
  return current
}

const air: Read = async (fetch, signal, now) => {
  const rows = await readSource(STREAMS.aqhi, AQHI_COLUMNS, fetch, signal)
  let latest: Extract<Reading, { kind: 'air' }> | undefined
  for (const row of rows) {
    const area = toArea(row)
    if (area?.name !== 'Prince George' || !datedObservation(row.DATE_PST, area.observed, now)) continue
    const index = aqhiIndex(area.value)
    if (index && (!latest || latest.at < area.observed)) latest = { kind: 'air', index, at: area.observed }
  }
  if (!latest) throw Error('No dated Prince George AQHI observation.')
  return latest
}

export const readers: Record<ReadingId, Read[]> = {
  weather: [stationWeather, cityWeather],
  air: [air],
  fires: [(fetch, signal, now) => firesAround(fetch, signal, now, { ...PG, km: FIRE_KM })],
  quakes: [(fetch, signal, now) => earthquakesAround(fetch, signal, now, { ...PG, km: QUAKE_KM, days: QUAKE_DAYS })],
  permits: [async (fetch, signal, now) => (await permitReport(fetch, signal, now, false)).summary],
}

import { haversineKm } from '@/lib/geo'
import { validPoint, type WeatherPoint } from '../inspector/locations'
import { HOUR } from '../time'
import { cityForecastsUrl, readCityForecasts } from '@/lib/weather/cityForecasts'
import { fromCityPage, readRelay, relayUrl, type CityFeature, type CityForecast } from './cityForecasts'
import { observationHour, observationsUrl, readObservations, type Observation } from '@/lib/weather/observations'

const STATION_LIMIT = 500
const CITY_LIMIT = 150
export const RADIUS_KM = 100
export const STATION_AGE = 2 * HOUR
export const CITY_WARNING_AGE = 12 * HOUR
export const CITY_AGE = 24 * HOUR

export function inWest({ lat, lng }: WeatherPoint) {
  return lat >= 48 && lat <= 70 && lng >= -141 && lng <= -110
}

/** Request only a box around the selected point. Filter the corners by great-circle distance. */
export function reportBounds(point: WeatherPoint) {
  if (!inWest(point)) throw new Error('Choose a point in western Canada.')
  const { lat, lng } = point
  const dy = RADIUS_KM / 110
  const dx = dy / Math.cos(((lat + dy) * Math.PI) / 180)
  const round = (value: number) => Number(value.toFixed(4))
  return [round(lng - dx), round(lat - dy), round(lng + dx), round(lat + dy)] as const
}

interface Nearby<T> {
  place: T
  distance: number
}
export type StationReport = Nearby<Observation>
export type CityReport = Nearby<CityForecast> & { relay: boolean }

function nearest<T extends { latitude: number; longitude: number }>(point: WeatherPoint, places: T[]) {
  let best: Nearby<T> | undefined
  for (const place of places) {
    if (!validPoint(place.latitude, place.longitude)) continue
    const distance = haversineKm(point.lat, point.lng, place.latitude, place.longitude)
    if (distance <= RADIUS_KM && (!best || distance < best.distance)) best = { place, distance }
  }
  return best
}

/** A truncated result cannot establish which reporting location is nearest. Never page automatically. */
async function collection(url: string, limit: number, signal: AbortSignal): Promise<{ features: CityFeature[] }> {
  signal.throwIfAborted()
  const timeout = AbortSignal.timeout(12_000)
  const response = await fetch(url, {
    signal: typeof AbortSignal.any === 'function' ? AbortSignal.any([signal, timeout]) : signal,
    cache: 'no-store',
  })
  if (!response.ok) throw new Error('HTTP ' + response.status)
  const body = await response.json()
  signal.throwIfAborted()
  if (
    !Array.isArray(body?.features) ||
    body.features.length > limit ||
    body.numberMatched > body.features.length ||
    (Array.isArray(body.links) && body.links.some((link: { rel?: unknown } | null) => link?.rel === 'next')) ||
    body.exceededTransferLimit ||
    body.properties?.exceededTransferLimit
  )
    throw new Error('Incomplete local weather response.')
  return body
}

export async function loadStation(point: WeatherPoint, signal: AbortSignal): Promise<StationReport> {
  const hour = observationHour()
  const url = observationsUrl(reportBounds(point), hour, STATION_LIMIT)
  const data = await collection(url, STATION_LIMIT, signal)
  const report = nearest(point, readObservations(data, hour))
  if (!report) throw new Error('No nearby station reported for this hour.')
  return report
}

/** At most two reads. Use the dated relay only if the City Page API fails or
 * supplies no usable forecast within range. Never use it as a SWOB report. */
export async function loadCity(point: WeatherPoint, signal: AbortSignal): Promise<CityReport> {
  const bbox = reportBounds(point)
  async function lookup(relay: boolean) {
    const url = (relay ? relayUrl : cityForecastsUrl)(bbox, CITY_LIMIT)
    const data = await collection(url, CITY_LIMIT, signal)
    const cities = relay ? readRelay(data) : readCityForecasts(data).map(fromCityPage)
    const now = Date.now()
    const valid = cities.filter(({ periods, updated }) => periods.length && updated <= now && now - updated < CITY_AGE)
    const city = nearest(point, valid)
    if (!city) throw new Error('No recent city forecast within range.')
    return { ...city, relay }
  }
  try {
    return await lookup(false)
  } catch {
    signal.throwIfAborted()
    return lookup(true)
  }
}

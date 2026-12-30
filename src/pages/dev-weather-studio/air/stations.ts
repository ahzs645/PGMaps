import { fetchGzipText } from '@/lib/fetchJson'
import { AIR_STREAMS } from '@/pages/dev-gov/airMonitoringCatalog'
import { dateLabel, HOUR } from '../time'
import { observedAt, parserUrl, reading, request, rowsFor, text, timed } from './bcFeed'

export const STATION_CSV = AIR_STREAMS.stations.source
export const STATION_FEED = parserUrl(STATION_CSV)
export const STATION_SNAPSHOT = '/data/bc/bc_air_monitoring_stations.csv'
export const BC_LICENSE =
  'https://www2.gov.bc.ca/gov/content/data/policy-standards/data-policies/open-data/open-government-licence-bc'

export interface AirStation {
  id: string
  name: string
  lng: number
  lat: number
  /** UTC milliseconds of the hour ending. */
  observed: number | null
  pm25: number | null
  pm25Day: number | null
  speedKmh: number | null
  /** Meteorological direction, degrees clockwise from north, wind coming from. */
  from: number | null
}

export interface StationFeed {
  stations: AirStation[]
  snapshot: boolean
  asOf: number | null
}

function station(row: Record<string, unknown>): AirStation | null {
  const id = text(row.EMS_ID)
  const lat = reading(row.LATITUDE, 90)
  const lng = Number(text(row.LONGITUDE))
  // BC stations are north of the equator and west of Greenwich. Reject empty/zero coordinates.
  if (!id || !lat || !Number.isFinite(lng) || lng >= 0 || lng < -180 || text(row.STATUS) !== 'ON') return null
  const speed = reading(row.WSPD_SCLR)
  const unit = text(row.WSPD_UNIT)
  const pmUnit = /^(?:u|µ|μ)g\/m(?:3|³)$/i.test(text(row.PM25_UNIT))
  return {
    id,
    name: text(row.STATION_NAME) || id,
    lat,
    lng,
    observed: observedAt(row.DATE_PST),
    pm25: pmUnit ? reading(row.PM25) : null,
    pm25Day: pmUnit ? reading(row.PM25_24) : null,
    speedKmh: speed === null ? null : unit === 'm/s' ? speed * 3.6 : unit === 'km/h' ? speed : null,
    from: text(row.WDIR_UNIT) === 'Deg.' ? reading(row.WDIR_VEC, 360) : null,
  }
}

export function parseStations(body: string, snapshot = false): StationFeed {
  const rows = rowsFor(
    body,
    [
      'EMS_ID',
      'STATION_NAME',
      'DATE_PST',
      'LATITUDE',
      'LONGITUDE',
      'STATUS',
      'PM25',
      'PM25_UNIT',
      'WSPD_SCLR',
      'WSPD_UNIT',
      'WDIR_VEC',
      'WDIR_UNIT',
    ],
    snapshot,
  )
  const unique = new Map<string, AirStation>()
  for (const row of rows) {
    const next = station(row)
    if (!next) continue
    const previous = unique.get(next.id)
    if (!previous || (previous.observed ?? 0) < (next.observed ?? 0)) unique.set(next.id, next)
  }
  const stations = Array.from(unique.values()).sort((a, b) => a.name.localeCompare(b.name))
  if (!stations.length) throw new Error('No active BC stations with coordinates were found.')
  return { stations, snapshot, asOf: Math.max(...stations.map((s) => s.observed ?? 0)) || null }
}

export const MAX_AGE = 3 * HOUR

export async function loadStations(signal: AbortSignal): Promise<StationFeed> {
  try {
    return parseStations(await request(STATION_FEED, signal))
  } catch (error) {
    if (signal.aborted) throw error
    // This is the existing scraper-owned copy used by /airquality. Never label it as live.
    return parseStations(await fetchGzipText(STATION_SNAPSHOT, timed(signal)), true)
  }
}

/** Keep all 24 hour endings, including missing rows, so the chart cannot join across a gap. */
export async function loadHistory(id: string, signal: AbortSignal) {
  if (!/^[A-Z]?\d{3,7}$/.test(id)) throw new Error('Invalid BC station identifier.')
  const url = parserUrl(AIR_STREAMS.history.source.replace('{stationId}', id))
  const rows = rowsFor(await request(url, signal), ['EMS_ID', 'DATE_PST', 'PM25'])
  const hours = new Map<number, number | null>()
  for (const row of rows) {
    const time = observedAt(row.DATE_PST)
    if (time !== null && text(row.EMS_ID) === id && !hours.has(time)) hours.set(time, reading(row.PM25))
  }
  if (!hours.size) throw new Error('No PM2.5 history for this station.')
  const end = Math.max(...hours.keys())
  return Array.from({ length: 24 }, (_, index) => {
    const x = end - (23 - index) * HOUR
    return { x, pm25: hours.get(x) ?? null }
  })
}

export const hasPair = (s: AirStation) => s.pm25 !== null && s.speedKmh !== null && s.from !== null

/** Mark undated, future and more than three hours old observations as stale. */
export const isStale = (observed: number | null, now: number) =>
  observed === null || observed > now || now - observed > MAX_AGE

export const utc = (time: number | null) => (time === null ? 'Unknown time' : dateLabel(time, 'utc'))

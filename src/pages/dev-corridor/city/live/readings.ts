/** Current conditions are independent of the replay, light preview and construction-year filter. */
import { haversineKm } from '@/lib/geo'
import { normalizeStreet } from '@/lib/geo/civicAddress'
import { object } from '@/lib/jsonGuards'
import type { FetchFn } from '@/lib/state/services'
import { cityForecastsUrl, readCityForecasts } from '@/lib/weather/cityForecasts'
import { msToKmh } from '@/lib/weather/forecastUnits'
import { AQHI_COLUMNS, STATION_COLUMNS, toArea, toStation } from '@/pages/dev-gov-air/records'
import { readSource, STREAMS } from '@/pages/dev-gov-air/source'
import { aqhiIndex } from '@/pages/dev-gov-air/views'
import { pgDay } from './pgTime'

export { pgDay, PG_ZONE } from './pgTime'

const PG = { lat: 53.917, lng: -122.75 }
export const FIRE_KM = 100
export const QUAKE_KM = 300
export const QUAKE_DAYS = 30
export const PERMIT_DAYS = 90
export const OBSERVATION_MAX_AGE = 3 * 60 * 60_000
const DAY = 86_400_000

const PERMITS =
  'https://services2.arcgis.com/CnkB6jCzAsyli34z/arcgis/rest/services/Building_Permit_Applications/FeatureServer/3'
const FIRES =
  'https://services6.arcgis.com/ubm4tcTYICKBpist/arcgis/rest/services/BCWS_ActiveFires_PublicView/FeatureServer/0'
const QUAKES = 'https://earthquake.usgs.gov/fdsnws/event/1'
const MODELS = 'https://api.open-meteo.com/v1/forecast'

type Earthquake = { at: number; place: string | null; url: string | null }

export type Reading =
  | {
      kind: 'weather'
      via: 'station' | 'eccc' | 'model'
      temperature: number
      wind: number | null
      place: string
      at: number
    }
  | { kind: 'air'; index: number; at: number }
  | { kind: 'fires'; nearby: number; province: number; priorYears: number; partial: boolean; modified: number | null }
  | {
      kind: 'quakes'
      count: number
      largest: number | null
      largestEvent: Earthquake | null
      generated: number | null
      start: number
      end: number
      partial: boolean
      modified: number | null
    }
  | {
      kind: 'permits'
      count: number
      total: number
      priced: number
      start: string
      end: string
      latest: string | null
      partial: boolean
      modified: number | null
    }

export type ReadingId = Reading['kind']
type Read = (fetch: FetchFn, signal: AbortSignal, now: number) => Promise<Reading>

async function json(fetch: FetchFn, signal: AbortSignal, url: string) {
  const response = await fetch(url, { signal })
  if (!response.ok) throw Error(`The source returned HTTP ${response.status}.`)
  const data = object(await response.json(), 'Feed response')
  if (data.error) throw Error('The source rejected the query.')
  // This dates the response on the service, never an observation or an individual permit.
  const modified = Date.parse(response.headers.get('Last-Modified') ?? '')
  return { data, modified: Number.isFinite(modified) ? modified : null }
}

function features(data: Record<string, unknown>) {
  if (!Array.isArray(data.features)) throw Error('The source returned no list of records.')
  return data.features.map((feature: unknown) => object(feature, 'Feed record'))
}

const finite = (value: unknown): value is number => typeof value === 'number' && Number.isFinite(value)
const validTime = (time: unknown, now: number): time is number => finite(time) && time > 0 && time <= now + 5 * 60_000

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
    if (!datedObservation(row.DATE_PST, observed, now) || !finite(values.TEMP) || units.TEMP !== 'Deg.C') return []
    const wind =
      finite(values.WSPD_SCLR) && values.WSPD_SCLR >= 0 && units.WSPD_SCLR === 'm/s' ? msToKmh(values.WSPD_SCLR) : null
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
  const { data } = await json(fetch, signal, cityForecastsUrl([-123.05, 53.7, -122.4, 54.1], 20))
  const current = readCityForecasts({ features: features(data) }, now).find(
    ({ name }) => name === 'Prince George',
  )?.current
  // An unzoned timestamp would be interpreted in the viewer's own device time zone.
  const at = current?.time && /(?:Z|[+-]\d\d:?\d\d)$/i.test(current.time) ? Date.parse(current.time) : NaN
  if (!current || !finite(current.temperature) || !validTime(at, now)) throw Error('No current ECCC observation.')
  return {
    kind: 'weather',
    via: 'eccc',
    temperature: current.temperature,
    wind: current.windSpeed !== null && current.windSpeed >= 0 ? current.windSpeed : null,
    place: current.station || 'Prince George',
    at,
  }
}

/** Model fallback at a fixed, rounded map location, never the user's position. */
const modelWeather: Read = async (fetch, signal, now) => {
  const { data } = await json(
    fetch,
    signal,
    `${MODELS}?latitude=${PG.lat.toFixed(2)}&longitude=${PG.lng.toFixed(2)}&current=temperature_2m,wind_speed_10m&timeformat=unixtime`,
  )
  const units = object(data.current_units, 'Weather units')
  const current = object(data.current, 'Model weather')
  const at = finite(current.time) ? current.time * 1000 : null
  if (
    units.time !== 'unixtime' ||
    units.temperature_2m !== '°C' ||
    !validTime(at, now) ||
    !finite(current.temperature_2m)
  )
    throw Error('No model temperature with confirmed units and time.')
  const speed = current.wind_speed_10m
  const wind = units.wind_speed_10m === 'km/h' && finite(speed) && speed >= 0 ? speed : null
  return { kind: 'weather', via: 'model', temperature: current.temperature_2m, wind, place: 'Downtown grid cell', at }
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

const fires: Read = async (fetch, signal, now) => {
  const query = new URLSearchParams({
    where: "FIRE_STATUS <> 'Out' AND FIRE_TYPE = 'Fire'",
    outFields: 'FIRE_NUMBER,FIRE_STATUS,FIRE_YEAR,FIRE_TYPE',
    outSR: '4326',
    f: 'geojson',
  })
  const { data, modified } = await json(fetch, signal, `${FIRES}/query?${query}`)
  const metadata = data.properties ? object(data.properties, 'Fire metadata') : {}
  if (data.exceededTransferLimit || metadata.exceededTransferLimit)
    throw Error('The wildfire service truncated its list.')
  let nearby = 0
  let located = 0
  const thisYear = Number(pgDay(now).slice(0, 4))
  let priorYears = 0
  const seen = new Set<string>()
  for (const record of features(data)) {
    const {
      FIRE_NUMBER: id,
      FIRE_STATUS: status,
      FIRE_YEAR: year,
      FIRE_TYPE: type,
    } = object(record.properties, 'Fire status')
    if (status === 'Out' || (typeof type === 'string' && type !== 'Fire')) continue
    if (
      type !== 'Fire' ||
      typeof status !== 'string' ||
      !status ||
      typeof id !== 'string' ||
      !id ||
      !finite(year) ||
      !Number.isInteger(year) ||
      year < 1900 ||
      year > thisYear
    )
      throw Error('Incomplete wildfire records.')
    // A fire can remain active in January. BCWS can reuse its number in a later fire year.
    const key = year + '-' + id
    if (seen.has(key)) continue
    seen.add(key)
    if (year < thisYear) priorYears++
    if (!record.geometry) continue
    const { coordinates, type: geometry } = object(record.geometry, 'Fire location')
    if (geometry !== 'Point' || !Array.isArray(coordinates)) continue
    const [lng, lat] = coordinates
    if (!finite(lat) || !finite(lng) || Math.abs(lat) > 90 || Math.abs(lng) > 180) continue
    located++
    if (haversineKm(PG.lat, PG.lng, lat, lng) <= FIRE_KM) nearby++
  }
  return { kind: 'fires', nearby, province: seen.size, priorYears, partial: located < seen.size, modified }
}

/** Link only when the provider's event page and the GeoJSON feature ID agree. */
function eventPage(id: unknown, url: unknown) {
  if (typeof id !== 'string' || !/^[a-z0-9_-]{1,64}$/i.test(id)) return null
  const canonical = 'https://earthquake.usgs.gov/earthquakes/eventpage/' + id
  return url === canonical ? canonical : null
}

const quakes: Read = async (fetch, signal, end) => {
  const start = end - QUAKE_DAYS * DAY
  const limit = 1000
  const query = new URLSearchParams({
    format: 'geojson',
    eventtype: 'earthquake',
    latitude: String(PG.lat),
    longitude: String(PG.lng),
    maxradiuskm: String(QUAKE_KM),
    starttime: new Date(start).toISOString(),
    endtime: new Date(end).toISOString(),
    limit: String(limit),
    orderby: 'magnitude',
  })
  const { data, modified } = await json(fetch, signal, `${QUAKES}/query?${query}`)
  const metadata = data.metadata ? object(data.metadata, 'USGS catalogue metadata') : {}
  if (metadata.status !== undefined && metadata.status !== 200) throw Error('USGS rejected the catalogue request.')
  if (metadata.generated !== undefined && (!validTime(metadata.generated, end) || metadata.generated < start))
    throw Error('The USGS response does not cover this period.')
  const events = features(data)
  let largest: number | null = null
  let largestEvent: Earthquake | null = null
  for (const record of events) {
    const { mag, time, place, url } = object(record.properties, 'Earthquake')
    if (!finite(time) || time < start || time > end)
      throw Error('The earthquake catalogue returned an unexpected date.')
    // USGS origin time is in milliseconds. The event's update and the
    // catalogue's generation time can both be much later than the earthquake.
    if (!finite(mag)) continue
    if (largest === null || mag > largest || (mag === largest && largestEvent && time > largestEvent.at)) {
      largest = mag
      largestEvent = {
        at: time,
        place: typeof place === 'string' ? place.trim() || null : null,
        url: eventPage(record.id, url),
      }
    }
  }
  return {
    kind: 'quakes',
    count: events.length,
    largest,
    largestEvent,
    start,
    end,
    partial: events.length >= limit,
    generated: validTime(metadata.generated, end) ? metadata.generated : null,
    modified,
  }
}

/** The City supplies a text date like "Nov  3 2026 12:00AM". Treat it as a local day, never an instant. */
function issueDate(value: unknown) {
  if (typeof value !== 'string') return null
  const match = /^([a-z]{3})\s+(\d{1,2})\s+(\d{4})(?:\s+\d{1,2}:\d{2}\s*[AP]M)?$/i.exec(value.trim())
  if (!match) return null
  const month = 'jan feb mar apr may jun jul aug sep oct nov dec'.split(' ').indexOf(match[1].toLowerCase())
  const date = new Date(Date.UTC(Number(match[3]), month, Number(match[2])))
  if (month < 0 || date.getUTCMonth() !== month || date.getUTCDate() !== Number(match[2])) return null
  return date.toISOString().slice(0, 10)
}

/** Calendar dates, including today. A folder identifies a permit even when the City repeats an address. */
export interface PermitRecord {
  address: string
  day: string
  kind: string
  value: number | null
  file: string
}

const SUMMARY_PAGE_SIZE = 2000
const LOCATION_BATCH_SIZE = 100
type EligiblePermit = Pick<PermitRecord, 'day' | 'file' | 'value'> & { id: number }

async function permitPage(fetch: FetchFn, signal: AbortSignal, query: URLSearchParams) {
  signal.throwIfAborted()
  const { data, modified } = await json(fetch, signal, `${PERMITS}/query?${query}`)
  signal.throwIfAborted()
  const rows = features(data)
  const more = data.exceededTransferLimit ?? false
  if (typeof more !== 'boolean' || (more && !rows.length)) throw Error('The City returned an incomplete page.')
  return { rows, modified, more }
}

/** Recheck file and issue day in case a City layer refresh reassigned an object ID.
 * A missing civic label is legitimate. A missing or changed permit invalidates the lookup. */
async function locatePermits(fetch: FetchFn, signal: AbortSignal, eligible: EligiblePermit[]) {
  const records = new Map<number, PermitRecord>()
  for (let i = 0; i < eligible.length; i += LOCATION_BATCH_SIZE) {
    const batch = eligible.slice(i, i + LOCATION_BATCH_SIZE)
    const pending = new Map(batch.map((entry) => [entry.id, entry]))
    // After a transfer limit, request only the outstanding IDs. ArcGIS can return them in any order.
    for (let page = 0; page < 4; page++) {
      const query = new URLSearchParams({
        objectIds: [...pending.keys()].join(','),
        outFields: 'ESRI_OID,FolderNumber,DateIssued,Address,StreetName,Type',
        returnGeometry: 'false',
        f: 'json',
      })
      const { rows, more } = await permitPage(fetch, signal, query)
      for (const row of rows) {
        const { ESRI_OID: id, FolderNumber, DateIssued, Address, StreetName, Type } = object(row.attributes, 'Permit')
        const entry = finite(id) && pending.get(id)
        if (
          !entry ||
          typeof FolderNumber !== 'string' ||
          FolderNumber.trim() !== entry.file ||
          issueDate(DateIssued) !== entry.day
        )
          throw Error('The City permit list changed during the address lookup.')
        pending.delete(entry.id)
        const street = typeof StreetName === 'string' ? normalizeStreet(StreetName) : ''
        if (!finite(Address) || !Number.isSafeInteger(Address) || Address <= 0 || !street) continue
        records.set(entry.id, {
          address: Address + ' ' + street,
          day: entry.day,
          kind: typeof Type === 'string' ? Type.trim() : '',
          file: entry.file,
          value: entry.value,
        })
      }
      if (!more) break
      if (!pending.size) throw Error('The City returned an unexpected transfer limit.')
    }
    if (pending.size) throw Error('The City returned an incomplete permit address lookup.')
  }
  return eligible.flatMap(({ id }) => records.get(id) ?? [])
}

/** The City's text issue dates require local filtering. Only request street details
 * for eligible, distinct files after the user turns on the map layer. */
export async function permitReport(fetch: FetchFn, signal: AbortSignal, now: number, locations: boolean) {
  const eligible: EligiblePermit[] = []
  const end = pgDay(now)
  const start = new Date(Date.parse(end) - (PERMIT_DAYS - 1) * DAY).toISOString().slice(0, 10)
  const years = new Set([start.slice(0, 4), end.slice(0, 4)])
  const query = new URLSearchParams({
    where: [...years].map((year) => `DateIssued LIKE '%${year}%'`).join(' OR '),
    outFields: 'ESRI_OID,FolderNumber,DateIssued,Value',
    returnGeometry: 'false',
    orderByFields: 'ESRI_OID',
    resultRecordCount: String(SUMMARY_PAGE_SIZE),
    f: 'json',
  })
  const objectIds = new Set<number>()
  const issued = new Set<string>()
  let latest: string | null = null
  let total = 0
  let priced = 0
  let partial = false
  for (let page = 0; page < 4; page++) {
    query.set('resultOffset', String(objectIds.size))
    const { rows, modified, more } = await permitPage(fetch, signal, query)
    if (rows.length > SUMMARY_PAGE_SIZE) throw Error('The City returned too many permits in one page.')
    for (const row of rows) {
      const { ESRI_OID: id, FolderNumber, DateIssued, Value } = object(row.attributes, 'Permit')
      if (!finite(id) || !Number.isSafeInteger(id) || id < 0 || objectIds.has(id))
        throw Error('The City returned an invalid page of permits.')
      objectIds.add(id)
      const folder = typeof FolderNumber === 'string' ? FolderNumber.trim() : ''
      const day = issueDate(DateIssued)
      if (!day || !folder) {
        partial = true
        continue
      }
      if (day < start || day > end || issued.has(folder)) continue
      issued.add(folder)
      const value = finite(Value) && Value >= 0 ? Value : null
      if (locations) eligible.push({ id, file: folder, day, value })
      if (!latest || day > latest) latest = day
      if (value !== null) {
        total += value
        priced++
      }
    }
    if (!more)
      return {
        records: locations ? await locatePermits(fetch, signal, eligible) : [],
        summary: { kind: 'permits' as const, count: issued.size, total, priced, start, end, latest, partial, modified },
      }
  }
  throw Error('Too many City permit pages to report a total.')
}

const permits: Read = async (fetch, signal, now) => (await permitReport(fetch, signal, now, false)).summary

export const readers: Record<ReadingId, Read[]> = {
  weather: [stationWeather, cityWeather, modelWeather],
  air: [air],
  fires: [fires],
  quakes: [quakes],
  permits: [permits],
}

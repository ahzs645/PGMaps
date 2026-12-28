/** What the trip planner reads whole: the road network, live road events, cell coverage, the aurora grid, places. */
import { decodeRoadNetwork, type RoadNetwork } from '@pgmaps/geo-toolkit/calculations'
import { wfsRead } from '@/lib/forestry/wfsReads'
import { fetchGzipBytes, fetchJson } from '@/lib/fetchJson'
import { steepRoads } from '@/lib/tripPlanner/roads'
import { cityForecastsUrl, readCityForecasts, type CityForecast } from '@/lib/weather/cityForecasts'
import {
  CRTC_WIRELESS_COVERAGE_GEOJSON_URL,
  prepareWirelessCoverage,
  type NetworkAvailabilityFeatureCollection,
} from '@/maps/networks/wirelessCoverage'

/** One read a page, shared by everyone who asks; a failed read is asked again next time. */
function once<T>(read: () => Promise<T>): () => Promise<T> {
  let kept: Promise<T> | undefined
  return () =>
    (kept ??= read().catch((error: unknown) => {
      kept = undefined
      throw error
    }))
}

export const loadRoads = once<RoadNetwork>(async () =>
  decodeRoadNetwork(await fetchGzipBytes('/data/trip-planner/roads-bc.bin.gz')),
)
/** From what grade a road counts as steep. */
export const loadSteepGrades = once(async () => steepRoads(await loadRoads(), 0.06))
export const loadCellSignal = once(async () =>
  prepareWirelessCoverage(await fetchJson<NetworkAvailabilityFeatureCollection>(CRTC_WIRELESS_COVERAGE_GEOJSON_URL)),
)

const OPEN511 = 'https://api.open511.gov.bc.ca/events'
interface RoadEvent {
  id: string
  description?: string
  severity?: string
  updated?: string
  geography?: GeoJSON.Geometry
  roads?: { name?: string }[]
}

/** The first sentence or two of DriveBC's description: what and where, without when it was last updated. */
export function eventWords(description: string): string {
  const words = description
    .split(/\s(?=Starting |Last update|Next update|Until |From \d)/)[0]
    .replace(/\s+/g, ' ')
    .trim()
  return words.length > 110 ? `${words.slice(0, words.lastIndexOf(' ', 108))}…` : words.replace(/\.$/, '')
}

async function roadEvents(type: string, signal: AbortSignal, classOf: (event: RoadEvent) => string) {
  const answer = await fetch(`${OPEN511}?format=json&status=ACTIVE&limit=500&event_type=${type}`, { signal })
  if (!answer.ok) throw new Error(`DriveBC answered ${answer.status}.`)
  const { events = [] } = (await answer.json()) as { events?: RoadEvent[] }
  return events.flatMap((event): GeoJSON.Feature[] =>
    event.geography
      ? [
          {
            type: 'Feature',
            geometry: event.geography,
            properties: {
              id: event.id,
              road: event.roads?.[0]?.name ?? '',
              what: eventWords(event.description ?? ''),
              severity: event.severity ?? 'MINOR',
              class: classOf(event),
            },
          },
        ]
      : [],
  )
}

export async function loadConstruction(signal: AbortSignal): Promise<GeoJSON.FeatureCollection> {
  return { type: 'FeatureCollection', features: await roadEvents('CONSTRUCTION', signal, () => 'work') }
}
export async function loadRoadConditions(signal: AbortSignal): Promise<GeoJSON.FeatureCollection> {
  const [conditions, incidents] = await Promise.all([
    roadEvents('ROAD_CONDITION', signal, (event) =>
      /\bice\b|icy|slippery/i.test(event.description ?? '') ? 'ice' : 'wet',
    ),
    roadEvents('INCIDENT', signal, () => 'incident'),
  ])
  return { type: 'FeatureCollection', features: [...conditions, ...incidents] }
}

export interface AuroraGrid {
  /** 360 longitudes from 0 by 181 latitudes from -90, a percent each. */
  values: Uint8Array
  forecastFor: string
}
export async function loadAurora(signal?: AbortSignal): Promise<AuroraGrid> {
  const answer = await fetch('https://services.swpc.noaa.gov/json/ovation_aurora_latest.json', { signal })
  if (!answer.ok) throw new Error(`NOAA answered ${answer.status}.`)
  const { coordinates, ...rest } = (await answer.json()) as { coordinates: [number, number, number][] } & Record<
    string,
    unknown
  >
  const values = new Uint8Array(360 * 181)
  for (const [longitude, latitude, chance] of coordinates) values[(latitude + 90) * 360 + (longitude % 360)] = chance
  return { values, forecastFor: String(rest['Forecast Time'] ?? '') }
}
export function auroraAt({ values }: AuroraGrid, longitude: number, latitude: number): number {
  const x = ((longitude % 360) + 360) % 360
  const y = Math.max(0, Math.min(179.999, latitude + 90))
  const [x0, y0] = [Math.floor(x), Math.floor(y)]
  const at = (i: number, j: number) => values[j * 360 + (i % 360)]
  const [fx, fy] = [x - x0, y - y0]
  return (
    (at(x0, y0) * (1 - fx) + at(x0 + 1, y0) * fx) * (1 - fy) +
    (at(x0, y0 + 1) * (1 - fx) + at(x0 + 1, y0 + 1) * fx) * fy
  )
}

/** What each town reports now, for the numbers under the names on the temperature layer. */
export const loadCityTemperatures = once<CityForecast[]>(async () => {
  const answer = await fetch(cityForecastsUrl([-140, 47, -113, 61]))
  if (!answer.ok) throw new Error(`Environment Canada answered ${answer.status}.`)
  return readCityForecasts(await answer.json()).filter((city) => city.current?.temperature != null)
})

export interface PlaceRecord {
  id: string
  name: string
  detail: string
  longitude: number
  latitude: number
  /** A camera's number, whose picture is read from DriveBC. */
  camera?: number
}

export async function readBcPlaces(
  layer: string,
  fields: readonly string[],
  sortBy: string,
  read: (row: Record<string, unknown>) => { name: string; detail: string } | null,
): Promise<PlaceRecord[]> {
  const { features } = await wfsRead({
    fetch: (url, init) => fetch(url, init),
    layer,
    filter: 'INCLUDE',
    propertyName: fields.join(','),
    sortBy,
    cap: 6000,
    pageSize: 6000,
  })
  return features.flatMap((feature, index): PlaceRecord[] => {
    const said = read(feature.properties)
    if (!said?.name || feature.geometry?.type !== 'Point') return []
    const [longitude, latitude] = feature.geometry.coordinates
    return [{ id: String(feature.id ?? index), ...said, longitude, latitude }]
  })
}

export const cameraImageUrl = (id: number) => `https://www.drivebc.ca/images/${id}.jpg`
export async function readCameras(): Promise<PlaceRecord[]> {
  const cameras = await fetchJson<{ id: number; name: string; caption: string; at: [number, number] }[]>(
    '/data/trip-planner/cameras.json',
  )
  return cameras.map(({ id, name, caption, at: [longitude, latitude] }) => ({
    id: String(id),
    name,
    detail: caption,
    longitude,
    latitude,
    camera: id,
  }))
}

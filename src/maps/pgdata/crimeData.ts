import type { CrimeIncident } from './types'
import { crimeTypeName } from './constants'
import { HEATMAP_COLOR_RAMPS } from '@pgmaps/geo-toolkit/map/map-styles'
const API_BASE = 'https://services2.arcgis.com/CnkB6jCzAsyli34z/arcgis/rest/services/PGCrime/FeatureServer/0/query'
const PAGE_SIZE = 2000

interface ArcGISFeature {
  properties: {
    OBJECTID: number
    File_Number: string | null
    Date: number | null
    CrimeType: string | null
    Time: string | null
    Address: string | null
    CommunityName: string | null
  }
  geometry: {
    coordinates: [number, number]
  }
}

function parseFeature(feature: ArcGISFeature): CrimeIncident | null {
  const props = feature.properties
  const coords = feature.geometry?.coordinates
  if (!coords || coords.length < 2 || !Number.isFinite(coords[0]) || !Number.isFinite(coords[1])) return null

  const dateMs = props.Date
  if (!dateMs || !Number.isFinite(new Date(dateMs).getTime())) return null

  return {
    id: props.OBJECTID,
    fileNumber: props.File_Number ?? '',
    date: new Date(dateMs),
    crimeType: crimeTypeName(props.CrimeType ?? 'Unknown'),
    time: props.Time ?? '',
    address: props.Address ?? '',
    community: props.CommunityName ?? 'Unknown',
    longitude: coords[0],
    latitude: coords[1],
  }
}

/** Each offset needs a stable tie-breaker for all the reports on the same day.
 * The server's count includes features without a usable date or location. */
export async function readCrimeHistory(
  read: <T>(url: string, signal?: AbortSignal) => Promise<T>,
  signal: AbortSignal,
) {
  const query = (params: Record<string, string>) => API_BASE + '?' + new URLSearchParams({ where: '1=1', ...params })
  const result = await read<{ count?: number }>(query({ returnCountOnly: 'true', f: 'json' }), signal)
  if (typeof result.count !== 'number' || !Number.isSafeInteger(result.count) || result.count < 0)
    throw Error('The service did not return a valid report count.')
  const total = result.count
  const reports = new Map<number, CrimeIncident>()
  let offset = 0
  // Bound concurrent JSON reads on a phone. On failure the remaining pages
  // can still map, but no missing page is represented as zero incidents.
  async function fetchNext() {
    while (offset < total) {
      if (signal.aborted) throw Error('Cancelled')
      const start = offset
      offset += PAGE_SIZE
      try {
        const page = await read<{ features?: ArcGISFeature[] }>(
          query({
            outFields: 'OBJECTID,CrimeType,CommunityName,Date,File_Number,Time,Address',
            orderByFields: 'Date DESC,OBJECTID DESC',
            resultRecordCount: String(PAGE_SIZE),
            resultOffset: String(start),
            outSR: '4326',
            f: 'geojson',
          }),
          signal,
        )
        if (!Array.isArray(page.features)) continue
        for (const feature of page.features) {
          const report = feature?.properties && parseFeature(feature)
          if (report && Number.isSafeInteger(report.id)) reports.set(report.id, report)
        }
      } catch (error) {
        if (signal.aborted) throw error
      }
    }
  }
  await Promise.all([fetchNext(), fetchNext(), fetchNext()])
  if (signal.aborted) throw Error('Cancelled')
  if (total && !reports.size) throw Error('Unable to load dated reports with locations. Try again.')
  const incidents = [...reports.values()].sort((a, b) => b.date.getTime() - a.date.getTime() || b.id - a.id)
  const partial = incidents.length !== total
  const range = incidents.length
    ? incidents[incidents.length - 1].date.toISOString().slice(0, 10) +
      ' – ' +
      incidents[0].date.toISOString().slice(0, 10)
    : ''
  const coverage =
    (partial ? 'Partial history · ' : '') +
    incidents.length.toLocaleString() +
    ' of ' +
    total.toLocaleString() +
    ' reports' +
    (range ? ' · ' + range : '')
  return { incidents, coverage, partial }
}

export const crimeWeight = (count: number) => (count ? Math.min(0.75, Math.max(0.12, 3600 / count)) : 0)
export const crimeDensity = {
  intensityStops: [
    [8, 0.45],
    [12, 1],
    [15, 1.6],
  ],
  radiusStops: [
    [8, 8],
    [12, 18],
    [15, 28],
  ],
  opacity: [
    [10, 0.76],
    [14, 0.68],
    [16, 0.45],
  ],
  colorRamp: HEATMAP_COLOR_RAMPS.crime,
} as const

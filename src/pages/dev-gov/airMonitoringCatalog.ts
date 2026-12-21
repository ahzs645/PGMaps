import { VIEWS, viewById } from '../dev-gov-air/views'

const AIR_ROOT = 'https://www.env.gov.bc.ca/epd/bcairquality/'
const CSV_ROOT = `${AIR_ROOT}aqo/csv/`
const WIDGET_ROOT = 'https://envistaweb.env.gov.bc.ca/aqo/csv/'
export const AIR_SOURCE_REPOSITORY = 'https://github.com/bcgov/air-monitoring-visualization'
export const AIR_RESEARCH_GUIDE = 'https://github.com/ahzs645/PGMaps/blob/main/docs/bc-air-monitoring-integration.md'

export const AIR_STREAMS = {
  stations: {
    title: 'Station inventory and latest pollutant readings',
    source: `${CSV_ROOT}bc_air_monitoring_stations.csv`,
    proposedProduct: '/data/bc/air-quality/latest-stations.geojson',
    identity: 'EMS_ID, with SERIAL_CODE retained for source links',
  },
  aqhiMap: {
    title: 'AQHI observations and forecast periods',
    source: `${CSV_ROOT}AQHIWebMap.csv`,
    proposedProduct: '/data/bc/air-quality/aqhi-areas.geojson',
    identity: 'AQHI_AREA',
  },
  aqhiSummary: {
    title: 'AQHI summary',
    source: `${CSV_ROOT}AQHIWeb.csv`,
    proposedProduct: '/data/bc/air-quality/aqhi-summary.json',
    identity: 'AQHI_AREA',
  },
  history: {
    title: 'Station or AQHI-area history',
    source: `${CSV_ROOT}Hourly_Raw_Air_Data/Station/{stationId}.csv`,
    proposedProduct: '/data/bc/air-quality/history/{stationId}.json',
    identity: 'Station ID and original observation timestamp',
  },
  smithers: {
    title: 'Smithers AQHI widget',
    source: `${WIDGET_ROOT}AQHIWeb-Smithers.csv`,
    proposedProduct: '/data/bc/air-quality/widgets/smithers.json',
    identity: 'AQHI_AREA',
  },
  kamloops: {
    title: 'Kamloops AQHI widget',
    source: `${WIDGET_ROOT}AQHIWeb-Kamloops.csv`,
    proposedProduct: '/data/bc/air-quality/widgets/kamloops.json',
    identity: 'AQHI_AREA',
  },
  comoxValley: {
    title: 'Comox Valley AQHI widget',
    source: `${WIDGET_ROOT}AQHIWeb-Comox-Valley.csv`,
    proposedProduct: '/data/bc/air-quality/widgets/comox-valley.json',
    identity: 'AQHI_AREA',
  },
} as const

export type AirStreamId = keyof typeof AIR_STREAMS

export interface AirCatalogEntry {
  id: string
  title: string
  description: string
  sourcePath: string
  sourceQuery?: string
  originalViewAvailable?: boolean
  wrapperUrl?: string
  streams: AirStreamId[]
  fields: string[]
  /** The PGMaps view that recreates it, on the air-quality dashboard. */
  native: string
  period: string
  recreation: string
}

// Keep the map field, averaging period and provincial link in step with the dashboard.
const pollutantMaps = VIEWS.flatMap<AirCatalogEntry>((view) => {
  if (!view.field || !view.period) return []
  return [
    {
      id: view.id,
      title: view.period === '1 hour' ? view.title.replace(', 1 hour', '') : view.tab,
      description: view.title,
      sourcePath: `readings/map_${view.id}.html`,
      native: `/dev/gov/air?view=${view.id}`,
      wrapperUrl: view.sourcePage,
      streams: ['stations', 'history'],
      fields: [view.field],
      period: view.period,
      recreation:
        'Each station uses the colour for its reported concentration. A hollow circle means the station has no reading for this pollutant. Select a station to see its hourly history.',
    },
  ]
})

export const HOURLY_MAPS = pollutantMaps.filter((entry) => entry.period === '1 hour')
export const ROLLING_MAPS = pollutantMaps.filter((entry) => entry.period !== '1 hour')

export const NETWORK_MAPS: AirCatalogEntry[] = [
  {
    id: 'aqhi',
    title: 'Air Quality Health Index',
    description: 'Observed AQHI, four forecast periods, health messages and links to area histories.',
    sourcePath: 'readings/map_aqhi.html',
    native: '/dev/gov/air',
    wrapperUrl: viewById('aqhi').sourcePage,
    streams: ['aqhiMap', 'history'],
    fields: ['VALUE', 'VALUE_CHAR', 'FIRST_FORECAST', 'SECOND_FORECAST', 'THIRD_FORECAST', 'FOURTH_FORECAST'],
    period: 'Observed AQHI and forecast periods',
    recreation:
      'Each point represents an AQHI area. Select it to see the current index, forecasts and hourly history for that area.',
  },
  {
    id: 'stations',
    title: 'All air monitoring stations',
    description: 'Station locations, operating status and the available pollutant measurements at each site.',
    sourcePath: 'readings/map_stations.html',
    native: '/dev/gov/air?view=stations',
    wrapperUrl: viewById('stations').sourcePage,
    streams: ['stations', 'history'],
    fields: ['EMS_ID', 'SERIAL_CODE', 'STATION_NAME', 'STATUS', 'LATITUDE', 'LONGITUDE'],
    period: 'Latest available observation per station',
    recreation: 'Select a station to see when it last reported, its measurements and a graph of hourly readings.',
  },
  {
    id: 'northeast',
    title: 'Northeast monitoring stations',
    description: 'Monitoring stations in northeast B.C.',
    sourcePath: 'readings/ne-stations-map.html',
    native: '/dev/gov/air?view=stations&region=northeast',
    streams: ['aqhiSummary', 'stations', 'history'],
    fields: ['VALUE', 'EMS_ID', 'LATITUDE', 'LONGITUDE'],
    period: 'Latest AQHI and station observations',
    recreation:
      'The map opens at the extent of the provincial northeast map. Switch to AQHI to see the area forecasts.',
  },
]

export const AIR_REPORTS: AirCatalogEntry[] = [
  {
    id: 'station-graph',
    title: 'Station history graph',
    description: 'Time series for a physical station, with selectable pollutant measurements.',
    sourcePath: 'data/station.html',
    native: '/dev/gov/air?view=pm25&id=E315110',
    sourceQuery: '?id=E315110',
    streams: ['history', 'aqhiSummary'],
    fields: ['DATE_LOCAL', 'DATE_PST', 'PM25', 'PM10', 'NO2', 'O3', 'SO2'],
    period: 'Source-provided hourly history',
    recreation:
      'The graph opens at Smithers Muheim Memorial. Choose up to four measurements to compare. Gaps mark hours without a reading.',
  },
  {
    id: 'aqhi-graph',
    title: 'AQHI history graph',
    description: 'AQHI-area history alongside the latest observations and forecast information.',
    sourcePath: 'data/aqhi.html',
    native: '/dev/gov/air?id=AQHI-SMITHERS',
    sourceQuery: '?id=AQHI-SMITHERS',
    streams: ['history', 'aqhiMap'],
    // AQHI_PLUS/RP/GP are variables in upstream graph-aqhi.js, not CSV columns. History supplies the plotted
    // AQHI_INT series; the AQHIWebMap stream supplies the latest-observation and forecast text.
    fields: [
      'DATE_LOCAL',
      'DATE_PST',
      'AQHI',
      'AQHI_INT',
      'AQHI_CHAR',
      'AQHIPLUS_Text',
      'AQHICURRENT_Text2',
      'AQHICURRENT_Text3',
    ],
    period: 'Source-provided AQHI history',
    recreation:
      'The graph opens at Smithers. Each column represents one hour. Hatching marks hours with no published index.',
  },
  {
    id: 'aqhi-table',
    title: 'AQHI summary table',
    description: 'Observed AQHI and forecast values in a province-wide table.',
    sourcePath: 'data/aqhi-table.html',
    native: '/dev/gov/air?table=aqhi',
    streams: ['aqhiSummary'],
    fields: ['AQHI_AREA', 'VALUE', 'DATE_PST'],
    period: 'Observed AQHI and forecast periods',
    recreation:
      'The table uses the same readings as the map. Sort by area or observation and download the filtered rows as CSV.',
  },
]

export const AREA_CARDS: AirCatalogEntry[] = (
  [
    ['smithers', 'Smithers', 'smithers'],
    ['kamloops', 'Kamloops', 'kamloops'],
    ['comox-valley', 'Comox Valley', 'comoxValley'],
  ] as const
).map(
  ([id, title, stream]): AirCatalogEntry => ({
    id: `widget-${id}`,
    title,
    description: 'A compact observation, forecast and health-message card for this AQHI area.',
    sourcePath: `aqhi-widget/${id}.html`,
    native: `/dev/gov/air?id=AQHI-${title.toUpperCase().replace(/ /g, '_')}`,
    originalViewAvailable: false,
    streams: [stream],
    fields: ['AQHI_AREA', 'VALUE', 'VALUE_CHAR', 'DATE_LOCAL', 'DATE_PST'],
    period: 'Observed AQHI and forecast periods',
    recreation:
      'The dashboard uses the provincial AQHI map feed for all areas. The original widget used the local CSV below.',
  }),
)

export function airSourcePage(path: string): string {
  return `${AIR_ROOT}${path}`
}

/** A reviewable configuration proposal; these products are not connected feeds. */
export function proposedAirStreamConfig(entry: AirCatalogEntry): string {
  return JSON.stringify(
    {
      id: `bc-air-${entry.id}`,
      status: 'proposed',
      ingestion: 'scheduled-csv-snapshot',
      fields: entry.fields,
      averagingPeriod: entry.period,
      sources: entry.streams.map((id) => ({ id, ...AIR_STREAMS[id] })),
    },
    null,
    2,
  )
}

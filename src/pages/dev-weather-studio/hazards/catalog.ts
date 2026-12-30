/** Public sources of the markers and boundaries drawn in the studio. */
export const HAZARDS = [
  {
    id: 'warnings-ca',
    label: 'Canadian alerts',
    color: '#facc15',
    source: 'ECCC',
    url: 'https://weather.gc.ca/warnings/index_e.html',
    description: 'Weather alerts by area and risk colour. Check the official bulletin before acting.',
  },
  {
    id: 'warnings-us',
    label: 'US watches & warnings',
    color: '#fb7185',
    source: 'NOAA NWS',
    url: 'https://www.weather.gov/',
    description: 'US warning areas, watches and advisories. Tornado warnings appear in red.',
  },
  {
    id: 'warnings-no',
    label: 'Norway alerts',
    color: '#fb923c',
    source: 'MET Norway',
    url: 'https://api.met.no/weatherapi/metalerts/2.0/documentation',
    description: 'Norwegian land, coastal and marine warnings in English. Refresh manually for updates.',
  },
  {
    id: 'fronts',
    label: 'Weather fronts',
    color: '#5bb8ff',
    source: 'NOAA WPC',
    url: 'https://www.wpc.ncep.noaa.gov/national_forecast/natfcst.php',
    description: 'Cold, warm, stationary and occluded fronts and troughs from three daily forecast charts.',
  },
  {
    id: 'hurricanes',
    label: 'Tropical cyclones',
    color: '#e9a8ff',
    source: 'NOAA NHC',
    url: 'https://www.nhc.noaa.gov/',
    description: 'Tracks, cones, coastal alerts and development areas in the Atlantic and eastern and central Pacific.',
  },
  {
    id: 'tropical-axes',
    label: 'ITCZ & tropical waves',
    color: '#34d399',
    source: 'NHC via Iowa State',
    url: 'https://www.nhc.noaa.gov/text/MIATWDAT.shtml',
    description: 'Approximate ITCZ, monsoon trough and wave axes from explicit coordinates in NHC discussions.',
  },
  {
    id: 'wildfires',
    label: 'Active fires',
    color: '#ff8848',
    source: 'NRCan / BCWS',
    url: 'https://cwfis.cfs.nrcan.gc.ca/interactive-map',
    description: 'Agency-reported incidents in Canada, with a provincial fallback for BC.',
  },
  {
    id: 'fire-perimeters',
    label: 'Fire perimeters',
    color: '#ef604a',
    source: 'NRCan / BCWS',
    url: 'https://cwfis.cfs.nrcan.gc.ca/interactive-map',
    description: 'Estimated seasonal burn footprints in Canada, or mapped active fire boundaries in BC.',
  },
  {
    id: 'fire-danger',
    label: 'Fire danger snapshot',
    color: '#E0A000',
    source: 'NRCan CWFIS via Esri Canada',
    url: 'https://www.arcgis.com/home/item.html?id=3d07bbe91b59419783f0582ad95c5aa1',
    description: 'Dated Canadian fire danger ratings. The relay date is independent of the timeline.',
  },
  {
    id: 'hotspots',
    label: 'Satellite hotspots',
    color: '#ffbf47',
    source: 'NOAA HMS',
    url: 'https://www.ospo.noaa.gov/products/land/hms.html',
    description: 'Heat detections in the latest daily analysis, including agricultural and prescribed burns.',
  },
  {
    id: 'earthquakes',
    label: 'Earthquakes',
    color: '#f697cb',
    source: 'USGS',
    url: 'https://earthquake.usgs.gov/earthquakes/map/',
    description:
      'Magnitude 2.5+ from the USGS weekly feed. Larger circles show stronger events. Colour indicates depth.',
  },
] as const

export type HazardId = (typeof HAZARDS)[number]['id']

export interface HazardStatus {
  state: 'loading' | 'ready' | 'empty' | 'error' | 'stale'
  count: number
  message: string
  /** Credit the active provider, relay, archive and auxiliary context in exports. */
  credit?: string
  /** Exact discussion or high seas text underlying the displayed publication date. */
  bulletin?: string
  fit?: () => void
  /** UTC milliseconds. Provider timestamp when supplied, otherwise the successful read time. */
  asOf: number | null
}

export type HazardStatuses = Partial<Record<HazardId, HazardStatus>>

export type QuakeHours = 1 | 24 | 168

export interface HazardOptions {
  /** Null reads the latest reports. Otherwise filter by the selected UTC frame, in milliseconds. */
  time: number | null
  minMagnitude?: number
  quakeHours?: QuakeHours
  tornadoOnly?: boolean
  tropicalReplay?: boolean
  replayTime?: number
}

export function hazardById(id: HazardId) {
  return HAZARDS.find((layer) => layer.id === id)!
}

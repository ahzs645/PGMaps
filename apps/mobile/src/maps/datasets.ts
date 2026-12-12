import { parseCsvRecords } from '@/lib/parseCsv'
import { reading } from '@/lib/mapApps/insights'
import type { MapAppId } from '@/lib/mapApps/catalogue'
import { point, type Place } from '@/lib/mapApps/places'
import { monitorsFromRows, parseCsv } from '@/maps/airquality/monitorRows'
import { BCER_DATA_BASE } from '@/lib/bcer/data'
import type { BcerWellRecord } from '@/maps/pgdata/bcerData'
import { projects } from './projects'
import { explorer, food, parks, transit } from './local'
import { communityData, census, drought } from './regions'
import { reader, type Reader } from './source'

import type { Version } from '../offline/versions'
export type Dataset = {
  versions?: Version[]
  places: Place[]
  note?: string
  choices?: string[]
  select?: (i: number) => Dataset
}
type Read = (r: Reader) => Promise<Dataset>
type Props = Record<string, unknown>

function text(value: unknown): string {
  if (Array.isArray(value)) return value.map(text).filter(Boolean).join(', ')
  return typeof value === 'string' || typeof value === 'number' ? String(value).trim() : ''
}

/** Only the columns listed for a mode reach the phone's search, details and map. */
function layer(path: string, name: string, title: string, fields: Record<string, string>, note?: string): Read {
  return async (r) => {
    const rows = await r.geo(path)
    return {
      note,
      places: rows.map(({ properties, geometry }) => {
        const attrs: Props = properties!
        const detail = Object.entries(fields).flatMap(([field, label]) => {
          const value = text(attrs[field])
          return value ? [label + ' · ' + value] : []
        })
        return { geometry, layer: name, title: text(attrs[title]) || name, detail }
      }),
    }
  }
}

const air: Read = async (r) => {
  const [csv, province] = await Promise.all([
    r.get('/data/monitors.csv').then((res) => res.text()),
    r
      .get('/data/bc/bc_air_monitoring_stations.csv')
      .then((res) => res.text())
      .catch(() => ''),
  ])
  const stations = parseCsvRecords(province).filter((row) => row.EMS_ID && (row.PM25_INSTRUMENT || row.PM25))
  const provincial = monitorsFromRows(
    stations.map((s) => ({
      id: s.EMS_ID,
      network: 'BC ENV',
      name: s.STATION_NAME,
      latitude: s.LATITUDE,
      longitude: s.LONGITUDE,
      pm25Recent: s.PM25,
      date: s.DATE_PST,
    })),
    false,
  )
  const rows = [
    ...provincial,
    ...monitorsFromRows(parseCsv(csv), false).filter(
      (m) =>
        !provincial.some(
          (p) =>
            m.network === 'FEM' &&
            p.name === m.name &&
            Math.abs(p.latitude - m.latitude) < 0.0001 &&
            Math.abs(p.longitude - m.longitude) < 0.0001,
        ),
    ),
  ]
  return {
    note: 'Snapshot · check the date on each reading.',
    places: rows.map((m) => ({
      title: m.name,
      facts: { station: { id: m.id, network: m.network, pm25: reading(m.pm25Recent) } },
      geometry: point(m.longitude, m.latitude),
      layer: m.network || 'Monitors',
      detail: [
        m.dateObserved || 'Date unavailable',
        m.pm25Recent == null ? 'No PM2.5 reading' : 'PM2.5 · ' + m.pm25Recent + ' µg/m³',
      ],
    })),
  }
}

const water: Read = async (r) => {
  const rows = await r.json<
    {
      latitude: number
      longitude: number
      name: string
      facility_name: string
      city: string
      facility_type: string
      last_inspection: string
    }[]
  >('/data/water/drinking_water_facilities.json')
  return {
    note: 'Facility locations only. Confirm the serving system and check current notices with the issuer.',
    places: rows.flatMap((p) => {
      const geometry = point(p.longitude, p.latitude)
      return geometry
        ? [
            {
              title: p.facility_name || p.name,
              layer: 'Water systems',
              geometry,
              detail: [p.city, p.facility_type, p.last_inspection].filter(Boolean),
            },
          ]
        : []
    }),
  }
}

const wells: Read = async (r) => {
  const rows = await r.json<BcerWellRecord[]>(BCER_DATA_BASE + '/wells/search.json.gz')
  return {
    places: rows.flatMap((w) => {
      const geometry = point(w.surfLon, w.surfLat)
      return geometry
        ? [
            {
              title: w.wellName || 'Well ' + w.waNum,
              layer: 'Wells',
              geometry,
              detail: ['WA ' + w.waNum, w.operator ?? '', w.areaDesc ?? '', w.formDesc ?? ''].filter(Boolean),
            },
          ]
        : []
    }),
  }
}

const remediation: Read = async (r) => {
  const base = 'https://data.map.ahmad.sh/bc/environmental-remediation/v1/'
  const m = await r.json<{ schemaVersion: number; resource: string }>(base + 'map-manifest.json')
  if (m.schemaVersion !== 1 || !/^sites-[a-f0-9]{64}\.geojson\.gz$/.test(m.resource))
    throw Error('Unknown site registry format.')
  return layer(
    base + m.resource,
    'Registry sites',
    'name',
    { siteId: 'Site', address: 'Address', victoriaFile: 'Victoria file', regionalFile: 'Regional file' },
    'Registry locations only. Site conditions and extent require verification.',
  )(r)
}

const flood: Read = async (r) => {
  const data = await r.json<{ features: { attributes: Record<string, string | number> }[] }>(
    'https://services6.arcgis.com/ubm4tcTYICKBpist/arcgis/rest/services/StationInformation/FeatureServer/0/query?where=1%3D1&outFields=*&returnGeometry=true&f=json&resultRecordCount=2000',
  )
  return {
    note: 'Station observations only. Check the issuing agency for current notices.',
    places: data.features.flatMap(({ attributes: a }) => {
      const geometry = point(+a.LONGITUDE, +a.LATITUDE)
      return geometry
        ? [
            {
              title: String(a.Station_Name || a.Station_ID),
              layer: 'River stations',
              geometry,
              detail: [
                String(a.Station_ID),
                text(a.Current_Reading_),
                text(a.Return_Period),
                a.Updated_at ? new Date(+a.Updated_at).toLocaleString() : 'Update time unavailable',
              ].filter(Boolean),
            },
          ]
        : []
    }),
  }
}

function reportDay(value: number | string | null) {
  if (!value) return
  const d = new Date(value)
  if (Number.isFinite(d.getTime())) return d.toISOString().slice(0, 10)
}

const crime: Read = async (r) => {
  const url =
    'https://services2.arcgis.com/CnkB6jCzAsyli34z/arcgis/rest/services/PGCrime/FeatureServer/0/query?where=1%3D1&outFields=CrimeType,CommunityName,Date,File_Number&orderByFields=Date%20DESC&resultRecordCount=2000&outSR=4326&f=geojson'
  const rows = await r.geo(url)
  return {
    note: 'Most recent 2,000 reports at most. Historical incidents only.',
    places: rows.map(({ properties: p, geometry }) => ({
      title: p!.CrimeType || 'Incident',
      layer: 'Reports',
      facts: { day: reportDay(p!.Date) },
      geometry,
      detail: [p!.CommunityName, reportDay(p!.Date) ?? '', p!.File_Number].filter(Boolean),
    })),
  }
}

const heat: Read = async (r) => {
  const sets = await Promise.all([
    layer('/data/heat-shade/citypg_trees.geojson', 'Trees', 'CommonName', {
      Location: 'Location',
      SpeciesName: 'Species',
      TreeHeight_m: 'Height (m)',
    })(r),
    layer('/data/heat-shade/citypg_intact_forest.geojson', 'Forest', 'OBJECTID', {})(r),
    layer('/data/heat-shade/citypg_community_facility.geojson', 'Facilities', 'FacilityDescription', {
      FacilityClass: 'Class',
    })(r),
  ])
  return {
    places: sets.flatMap((set) => set.places),
    note: 'Tree locations are a proxy for shade. Facility hours are unknown.',
  }
}

const sources: Record<MapAppId, Read> = {
  explorer,
  food: async (r) => ({ places: await food(r) }),
  parks: async (r) => ({ places: await parks(r) }),
  transit: async (r) => ({ places: await transit(r), note: 'Scheduled service and route shapes only.' }),
  air,
  projects,
  crime,
  water,
  flood,
  remediation,
  heatShade: heat,
  bcer: wells,
  assessment: layer('/data/bc-assessment/parcels.geojson', 'Properties', 'address', {
    val: 'Assessed ($)',
    land: 'Land ($)',
    bldg: 'Building ($)',
    yr: 'Built',
    pid: 'PID',
  }),
  ev: async (r) => ({
    note: 'Station inventory · live availability unknown.',
    places: (await r.geo('/data/ev-charging/stations.geojson')).map(({ properties, geometry }) => {
      const p = properties!
      const connectors: string[] = Array.isArray(p.connectors)
        ? p.connectors.filter((v: unknown) => typeof v === 'string')
        : []
      const fast = reading(p.dcFast),
        level2 = reading(p.level2)
      return {
        title: text(p.name) || 'Charger',
        geometry,
        layer: 'Chargers',
        facts: { charger: { connectors, fast, level2 } },
        detail: [
          [p.city, p.province].filter(Boolean).join(', '),
          text(p.network),
          text(p.access),
          connectors.join(', '),
          'DC fast · ' + (fast ?? 'Not reported'),
          'Level 2 · ' + (level2 ?? 'Not reported'),
          p.updatedAt ? 'Updated · ' + text(p.updatedAt).slice(0, 10) : '',
        ].filter(Boolean),
      }
    }),
  }),
  monitoring: layer('/data/enmods/enmods_locations.geojson.gz', 'Monitoring sites', 'NAME', {
    ID: 'ID',
    TYPE: 'Type',
    FIELD_VISIT_COUNT: 'Visits',
    LATEST_FIELD_VISIT: 'Last visit',
  }),
  network: layer(
    '/data/canada/cell-sites/cell-sites.geojson.gz',
    'Cell sites',
    'location',
    { operators: 'Operators', technologies: 'Technologies', lastChanged: 'Changed' },
    'ISED sites. See the web map for carrier coverage.',
  ),
  openLitterMap: layer('/data/open-litter-map/open_litter_map_pg.geojson.gz', 'Reports', 'summary', {
    datetime: 'Recorded',
    categoryNames: 'Categories',
    objectNames: 'Objects',
    litterCount: 'Items',
  }),
  wars: layer('/data/wars/northern_region_wildlife_accidents.geojson.gz', 'Wildlife', 'species', {
    nearestTown: 'Nearest town',
    accidentDate: 'Recorded',
    quantity: 'Animals',
  }),
  icbc: layer('/data/icbc/prince_george_crash_locations.geojson', 'Collisions', 'location', {
    datasetTitle: 'Type',
    crashCount: 'Reports',
    year: 'Year',
    geocodeMatchType: 'Location match',
  }),
  drought,
  canue: (r) => census(r, true),
  census: (r) => census(r, false),
  walkability: (r) => communityData(r, 'walkability'),
  index: (r) => communityData(r, 'index'),
  density: (r) => communityData(r, 'density'),
  correlate: (r) => communityData(r, 'correlate'),
  parcelmap: async () => ({
    places: [],
    note: 'Zoom in and tap a screened parcel for its PID and region. Research candidates only. Verify access separately.',
  }),
}
export async function readDataset(id: MapAppId, signal: AbortSignal): Promise<Dataset> {
  const versions: Version[] = []
  const data = await sources[id](reader(signal, versions))
  return versions.length ? { ...data, versions } : data
}

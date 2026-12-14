import { facilityRating, WATER_HAZARD_DOT_COLORS } from '@/lib/mapApps/waterLegend'
import { FLOOD_POINT_BUCKETS, getReturnPeriodScore } from '@/lib/mapApps/floodLegend'
import { ENMODS_CATEGORIES, categoryIndex } from '@/lib/mapApps/monitoringLegend'
import { BCER_ORIENTATION_BUCKETS, wellOrientation } from '@/lib/mapApps/wellLegend'
import { parseCsvRecords } from '@/lib/parseCsv'
import { reading } from '@/lib/mapApps/insights'
import type { MapAppId } from '@/lib/mapApps/catalogue'
import { point, type Place } from '@/lib/mapApps/places'
import { monitorsFromRows, parseCsv } from '@/maps/airquality/monitorRows'
import { BCER_DATA_BASE } from '@/lib/bcer/data'
import type { BcerWellRecord } from '@/maps/pgdata/bcerData'
import { projects } from './projects'
import { explorer, food, parks, transit } from './local'
import { areaLevels, type AreaLevel } from '@/lib/mapApps/boundaries'
import { communityData, census, drought } from './regions'
import { reader, yieldToNavigation, type Reader } from './source'

import type { Version } from '../offline/versions'
export type Dataset = {
  versions?: Version[]
  places: Place[]
  note?: string
  choices?: string[]
  select?: (i: number) => Dataset
}
type Read = (r: Reader, level?: AreaLevel) => Promise<Dataset>
type Props = Record<string, unknown>

function text(value: unknown): string {
  if (Array.isArray(value)) return value.map(text).filter(Boolean).join(', ')
  return typeof value === 'string' || typeof value === 'number' ? String(value).trim() : ''
}

/** Only the columns listed for a mode reach the phone's search, details and map. */
function layer(
  path: string,
  name: string,
  title: string,
  fields: Record<string, string>,
  note?: string,
  category?: (attrs: Props) => Pick<Place, 'color' | 'legendLabel' | 'legendOrder' | 'facts'>,
): Read {
  const columns = Object.entries(fields)
  return async (r) => {
    const rows = await r.geo(path)
    const places: Place[] = []
    for (let i = 0; i < rows.length; i++) {
      if (rows.length >= 4096 && i % 2048 === 0) await yieldToNavigation(r.signal)
      const { properties, geometry } = rows[i]
      const attrs: Props = properties!
      const detail: string[] = []
      for (const [field, label] of columns) {
        const value = text(attrs[field])
        if (value) detail.push(label + ' · ' + value)
      }
      places.push({ geometry, layer: name, title: text(attrs[title]) || name, detail, ...category?.(attrs) })
    }
    return { note, places }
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
      const rating = facilityRating(p)
      const order = Object.keys(WATER_HAZARD_DOT_COLORS).indexOf(rating)
      return geometry
        ? [
            {
              title: p.facility_name || p.name,
              layer: 'Water systems',
              legendLabel: rating,
              color: WATER_HAZARD_DOT_COLORS[rating] ?? WATER_HAZARD_DOT_COLORS.Unknown,
              legendOrder: order < 0 ? undefined : order,
              geometry,
              detail: [p.city, p.facility_type, 'Facility rating · ' + rating, p.last_inspection].filter(Boolean),
            },
          ]
        : []
    }),
  }
}

const wells: Read = async (r) => {
  const rows = await r.json<BcerWellRecord[]>(BCER_DATA_BASE + '/wells/search.json.gz')
  const places: Place[] = []
  for (let i = 0; i < rows.length; i++) {
    if (rows.length >= 4096 && i % 2048 === 0) await yieldToNavigation(r.signal)
    const w = rows[i]
    const geometry = point(w.surfLon, w.surfLat)
    if (!geometry) continue
    const order = BCER_ORIENTATION_BUCKETS.findIndex((item) => item.id === wellOrientation(w.orientation))
    const bucket = BCER_ORIENTATION_BUCKETS[order]
    places.push({
      title: w.wellName || 'Well ' + w.waNum,
      layer: 'Wells',
      legendLabel: bucket.label,
      color: bucket.color,
      legendOrder: order,
      geometry,
      detail: ['WA ' + w.waNum, w.operator ?? '', w.areaDesc ?? '', w.formDesc ?? ''].filter(Boolean),
    })
  }
  return { places }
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
      const score = getReturnPeriodScore(text(a.Return_Period))
      const order = FLOOD_POINT_BUCKETS.findIndex((item) => item.test(score))
      const bucket = FLOOD_POINT_BUCKETS[order]
      return geometry
        ? [
            {
              title: String(a.Station_Name || a.Station_ID),
              layer: 'River stations',
              legendLabel: bucket.label,
              color: bucket.color,
              legendOrder: order,
              geometry,
              detail: [
                String(a.Station_ID),
                text(a.Current_Reading_) && 'Reading · ' + text(a.Current_Reading_),
                text(a.Return_Period) && 'Return period · ' + text(a.Return_Period),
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
  assessment: layer(
    '/data/bc-assessment/parcels.geojson',
    'Properties',
    'address',
    {
      val: 'Assessed ($)',
      land: 'Land ($)',
      bldg: 'Building ($)',
      yr: 'Built',
      pid: 'PID',
    },
    undefined,
    (attrs) => ({ facts: { assessed: reading(attrs.val) } }),
  ),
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
        facts: { charger: { access: text(p.access), connectors, fast, level2 } },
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
  monitoring: layer(
    '/data/enmods/enmods_locations.geojson.gz',
    'Monitoring sites',
    'NAME',
    {
      ID: 'ID',
      TYPE: 'Type',
      FIELD_VISIT_COUNT: 'Visits',
      LATEST_FIELD_VISIT: 'Last visit',
    },
    undefined,
    (attrs) => {
      const order = categoryIndex(text(attrs.TYPE))
      const bucket = ENMODS_CATEGORIES[order]
      return { legendOrder: order, legendLabel: bucket.label, color: bucket.color }
    },
  ),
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
  canue: (r, level) => census(r, true, level),
  census: (r, level) => census(r, false, level),
  walkability: (r) => communityData(r, 'walkability'),
  index: (r, level) => communityData(r, 'index', level),
  density: (r, level) => communityData(r, 'density', level),
  correlate: (r, level) => communityData(r, 'correlate', level),
  parcelmap: async () => ({
    places: [],
    note: 'Zoom in and tap a screened parcel for its PID and region. Research candidates only. Verify access separately.',
  }),
}
export async function readDataset(id: MapAppId, signal: AbortSignal, level?: AreaLevel): Promise<Dataset> {
  const versions: Version[] = []
  if (level && !areaLevels(id)?.includes(level)) throw Error('No measurements for that boundary.')
  const data = await sources[id](reader(signal, versions), level)
  return versions.length ? { ...data, versions } : data
}

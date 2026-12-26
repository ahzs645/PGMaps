import { readCrimeHistory } from '@/maps/pgdata/crimeData'
import { assessmentHistory } from '@/lib/mapApps/assessmentHistory'
import {
  REMEDIATION_R2_BASE,
  remediationResource,
  checkSiteCount,
  type RemediationManifest,
} from '@/maps/remediation/snapshot'
import { ALL_CATEGORIES } from '@/maps/bcassessment/constants'
import { reportDay } from '@/lib/mapApps/reportRange'
import { litterReports } from './litter'
import { siteMetadata } from './networkSites'
import { CELL_SITES_URL } from '@/maps/networks/cellSites'
import { waterMap } from './water'
import { icbcMap, type IcbcSource } from './collisions'
import { getAccidentMonth, type WarsManifest } from '@/maps/pgdata/warsData'
import { floodMap } from './flood'
import { monitoring } from './monitoring'
import { wellPlace } from './wells'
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
  crime?: { coverage: string; partial: boolean }
  icbc?: IcbcSource
  lab?: { input: import('./labs').LabInput; initial: ReturnType<typeof import('./labs').calculateLab> }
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
  category?: (
    attrs: Props,
  ) => Pick<Place, 'color' | 'legendLabel' | 'legendOrder' | 'facts'> & { operatorGroups?: string[] },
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
      facts: {
        station: { id: m.id, network: m.network, pm25: reading(m.pm25Recent), humidity: reading(m.metadata?.humidity) },
      },
      geometry: point(m.longitude, m.latitude),
      layer: m.network || 'Monitors',
      detail: [
        m.dateObserved || 'Date unavailable',
        m.pm25Recent == null ? 'No PM2.5 reading' : 'PM2.5 · ' + m.pm25Recent + ' µg/m³',
      ],
    })),
  }
}

const wells: Read = async (r) => {
  const rows = await r.json<BcerWellRecord[]>(BCER_DATA_BASE + '/wells/search.json.gz')
  const places: Place[] = []
  for (let i = 0; i < rows.length; i++) {
    if (rows.length >= 4096 && i % 2048 === 0) await yieldToNavigation(r.signal)
    const place = wellPlace(rows[i])
    if (place) places.push(place)
  }
  return { places, note: 'BC Energy Regulator · Surface locations. Gas totals in thousands of cubic metres.' }
}

const remediation: Read = async (r) => {
  const manifest = await r.json<RemediationManifest>(REMEDIATION_R2_BASE + 'map-manifest.json')
  const dataset = await layer(
    REMEDIATION_R2_BASE + remediationResource(manifest),
    'Registry sites',
    'name',
    {
      siteId: 'Site',
      description: 'Location notes',
      address: 'Address',
      victoriaFile: 'Victoria file',
      regionalFile: 'Regional file',
    },
    'Registry locations only. Site conditions and extent require verification. Retrieved ' +
      manifest.downloadedAt.slice(0, 10) +
      '.',
  )(r)
  checkSiteCount(manifest, dataset.places.length)
  return dataset
}

const crime: Read = async (r) => {
  const { incidents, coverage, partial } = await readCrimeHistory(r.json, r.signal)
  return {
    note:
      coverage +
      (partial ? '. Missing pages or locations. Retry before comparing dates.' : '. Historical incidents only.'),
    crime: { coverage, partial },
    places: incidents.map((report) => {
      const day = reportDay(report.date)!
      return {
        title: report.crimeType,
        geometry: point(report.longitude, report.latitude),
        layer: 'Reports',
        facts: { day },
        detail: [report.community, day, report.fileNumber, report.address].filter(Boolean),
      }
    }),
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

const cellSites = layer(
  CELL_SITES_URL,
  'Cell sites',
  'location',
  {
    operators: 'Operators',
    technologies: 'Technologies',
    lastChanged: 'Changed',
    province: 'Province',
    bands: 'Spectrum bands',
    heightM: 'Height (m)',
    records: 'ISED records',
  },
  'ISED licence sites and reported CRTC coverage. Actual service varies.',
  siteMetadata,
)

const sources: Record<MapAppId, Read> = {
  explorer,
  food: async (r) => ({ places: await food(r) }),
  parks: async (r) => ({ places: await parks(r) }),
  transit: async (r) => ({ places: await transit(r), note: 'Scheduled service and route shapes only.' }),
  air,
  projects,
  crime,
  water: waterMap,
  flood: (r) => floodMap(r, 'current'),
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
    (attrs) => ({
      facts: {
        assessed: reading(attrs.val),
        parcel: {
          land: reading(attrs.land),
          building: reading(attrs.bldg),
          category: ALL_CATEGORIES.find((category) => category === attrs.cat) ?? 'other',
        },
        assessmentHistory: assessmentHistory(attrs.hist),
        pid: text(attrs.pid),
        assessmentId: text(attrs.oid_evbc),
        yearBuilt: reading(attrs.yr) ?? undefined,
      },
    }),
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
        facts: { charger: { network: text(p.network), access: text(p.access), connectors, fast, level2 } },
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
  monitoring,
  network: async (r) => {
    try {
      return await cellSites(r)
    } catch (error) {
      if (r.signal.aborted) throw error
      // The public CRTC geometry remains independently available.
      return { places: [], note: 'Unavailable · ISED cell sites. Retry to reload the site inventory.' }
    }
  },
  openLitterMap: litterReports,
  wars: async (r) => {
    const manifest = await r.json<WarsManifest>('/data/wars/manifest.json')
    return layer(
      manifest.geojson,
      'Wildlife',
      'species',
      {
        nearestTown: 'Nearest town',
        accidentDate: 'Recorded',
        quantity: 'Animals',
        timeOfKill: 'Time',
        sex: 'Sex',
        age: 'Age',
        serviceArea: 'Service area',
      },
      [manifest.coverage, manifest.sourceCitation, 'Updated ' + manifest.generatedAt.slice(0, 10)].join(' · '),
      (attrs) => {
        const accidentDate = text(attrs.accidentDate)
        return {
          facts: {
            day: reportDay(accidentDate),
            wars: {
              year: Number(attrs.year),
              month: getAccidentMonth({ accidentDate }),
              quantity: Number(attrs.quantity),
            },
          },
        }
      },
    )(r)
  },
  icbc: icbcMap,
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

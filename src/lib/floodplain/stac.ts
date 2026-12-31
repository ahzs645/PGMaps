/**
 * New Graph Environment's stac-floodplains-bc catalogue (https://images.a11s.one, collection
 * `stac-floodplains-bc`; MIT): one item per BC watershed group with the floodplain at flood factor 4
 * and its land cover 2017–2023 from Esri / Impact Observatory's 10 m annual maps (CC BY 4.0), as
 * Cloud-Optimized GeoTIFFs on a public S3 bucket that answers any origin with range reads. This file
 * builds the search and reads each item into what the page needs. DOM and network free.
 */

export const FLOODPLAIN_STAC_API = 'https://images.a11s.one'
export const FLOODPLAIN_COLLECTION = 'stac-floodplains-bc'
/** Only COGs from the catalogue's own bucket are read. */
export const FLOODPLAIN_ASSET_PREFIX = 'https://stac-floodplains-bc.s3.us-west-2.amazonaws.com/'
export const FLOODPLAIN_CATALOGUE_PAGE = 'https://www.newgraphenvironment.com/stac_floodplains_bc/'

/** A source of the page's data and its licence: `name (licence)` on the map, in full in the sidebar. */
export interface FloodplainSource {
  /** The short name the map's credit uses. */
  name: string
  /** What it is and who publishes it, for the sidebar. */
  title: string
  href: string
  /** The licence's short name (the map's credit) and full name (the sidebar). */
  licence: string
  licenceName: string
  licenceHref: string
  /** Changes made to it, as the licence asks (CC BY 4.0's "modified"). */
  note?: string
  /** Credited on the floodplain tiles; otherwise only the valley floors use it. */
  onTiles: boolean
}

const CC_BY = {
  licence: 'CC BY 4.0',
  licenceName: 'Creative Commons Attribution 4.0',
  licenceHref: 'https://creativecommons.org/licenses/by/4.0/',
}
const OGL_CANADA = {
  licence: 'OGL-Canada',
  licenceName: 'Open Government Licence – Canada',
  licenceHref: 'https://open.canada.ca/en/open-government-licence-canada',
}
const OGL_BC = {
  licence: 'OGL-BC',
  licenceName: 'Open Government Licence – British Columbia',
  licenceHref: 'https://www2.gov.bc.ca/gov/content/data/policy-standards/open-data/open-government-licence-bc',
}

/** Every source the page draws or counts, as stac-floodplains-bc's `ATTRIBUTION.md` lists them, and the valley run's. */
export const FLOODPLAIN_SOURCES: readonly FloodplainSource[] = [
  {
    name: 'stac-floodplains-bc',
    title: 'stac-floodplains-bc catalogue, New Graph Environment',
    href: FLOODPLAIN_CATALOGUE_PAGE,
    ...CC_BY,
    onTiles: true,
  },
  {
    name: 'IO LULC',
    title: 'Impact Observatory / Esri 10 m annual land cover (IO LULC)',
    href: 'https://www.impactobservatory.com/',
    ...CC_BY,
    note: 'modified',
    onTiles: true,
  },
  {
    name: 'MRDEM-30',
    title: 'MRDEM-30 elevation, Natural Resources Canada',
    href: 'https://open.canada.ca/data/en/dataset/18752265-bda3-498c-a4ba-9dfe68cb98da',
    ...OGL_CANADA,
    onTiles: true,
  },
  {
    name: 'FWA',
    title: 'BC Freshwater Atlas streams, Province of British Columbia (via fwapg)',
    href: 'https://www2.gov.bc.ca/gov/content/data/geographic-data-services/topographic-data/freshwater',
    ...OGL_BC,
    onTiles: true,
  },
  {
    name: 'bcfishpass',
    title: 'Channel width from bcfishpass (valley floors)',
    href: 'https://github.com/smnorris/bcfishpass',
    licence: 'ODbL',
    licenceName: 'Open Database License',
    licenceHref: 'https://opendatacommons.org/licenses/odbl/1-0/',
    onTiles: false,
  },
]

/**
 * The floodplain tiles' credit in the map's ⓘ: each source by name and its licence's short name.
 * The sidebar's Sources section lists them in full; the four licences at length filled a sixth of a
 * phone's map.
 */
export const FLOODPLAIN_CREDIT = FLOODPLAIN_SOURCES.filter((s) => s.onTiles)
  .map((s) => `${s.name} (${s.licence})`)
  .join(' · ')

/** The fields the page reads; the items' footprint geometries alone are several megabytes each. */
const SEARCH_FIELDS = [
  'id',
  'bbox',
  'properties',
  'assets.transition_2017_2023.href',
  'assets.classified_2017.href',
  'assets.classified_2023.href',
  'assets.floodplain.href',
]

export function floodplainSearchUrl(limit = 100): string {
  const params = new URLSearchParams({
    collections: FLOODPLAIN_COLLECTION,
    limit: String(limit),
    fields: SEARCH_FIELDS.join(','),
  })
  return `${FLOODPLAIN_STAC_API}/search?${params}`
}

export interface FloodplainPublished {
  grossLossHa: number | null
  grossGainHa: number | null
  netHa: number | null
  grossLossFootprintHa: number | null
  grossGainFootprintHa: number | null
  netFootprintHa: number | null
  floodplainKm2: { ff02: number | null; ff04: number | null; ff06: number | null }
}

export interface FloodplainItem {
  id: string
  /** Watershed group code (`NECR`). */
  wsg: string
  region: string
  /** Lon/lat bounds: west, south, east, north. */
  bbox: [number, number, number, number]
  /** The rasters' WGS84 / UTM zone. */
  epsg: number
  floodFactor: number | null
  transitionHref: string
  classifiedHrefs: { 2017: string | null; 2023: string | null }
  published: FloodplainPublished
}

const num = (v: unknown) => (typeof v === 'number' && Number.isFinite(v) ? v : null)
const href = (assets: Record<string, { href?: unknown } | undefined>, key: string) => {
  const value = assets[key]?.href
  return typeof value === 'string' && value.startsWith(FLOODPLAIN_ASSET_PREFIX) ? value : null
}

/** One catalogue item, or null when it lacks what the page reads (a transition COG on the bucket, a UTM zone). */
export function parseFloodplainItem(raw: unknown): FloodplainItem | null {
  if (!raw || typeof raw !== 'object') return null
  const item = raw as {
    id?: unknown
    bbox?: unknown
    properties?: Record<string, unknown>
    assets?: Record<string, { href?: unknown }>
  }
  const p = item.properties ?? {}
  const assets = item.assets ?? {}
  const transitionHref = href(assets, 'transition_2017_2023')
  const epsg = num(p['proj:epsg'])
  const bbox =
    Array.isArray(item.bbox) && item.bbox.length === 4 && item.bbox.every((v) => num(v) !== null) ? item.bbox : null
  if (typeof item.id !== 'string' || !transitionHref || !epsg || epsg < 32601 || epsg > 32660 || !bbox) return null
  return {
    id: item.id,
    wsg: typeof p.wsg === 'string' ? p.wsg : item.id.split('_')[0].toUpperCase(),
    region: typeof p.region === 'string' ? p.region : '',
    bbox: bbox as [number, number, number, number],
    epsg,
    floodFactor: num(p.flood_factor),
    transitionHref,
    classifiedHrefs: { 2017: href(assets, 'classified_2017'), 2023: href(assets, 'classified_2023') },
    published: {
      grossLossHa: num(p.gross_loss_ha),
      grossGainHa: num(p.gross_gain_ha),
      netHa: num(p.net_ha),
      grossLossFootprintHa: num(p.gross_loss_footprint_ha),
      grossGainFootprintHa: num(p.gross_gain_footprint_ha),
      netFootprintHa: num(p.net_footprint_ha),
      floodplainKm2: {
        ff02: num(p.floodplain_ff02_km2),
        ff04: num(p.floodplain_ff04_km2),
        ff06: num(p.floodplain_ff06_km2),
      },
    },
  }
}

/** A search answer's items, sorted by watershed group. */
export function parseFloodplainSearch(body: unknown): FloodplainItem[] {
  const features = (body as { features?: unknown })?.features
  if (!Array.isArray(features)) throw Error('The catalogue returned no item list.')
  return features
    .map(parseFloodplainItem)
    .filter((item): item is FloodplainItem => item !== null)
    .sort((a, b) => a.wsg.localeCompare(b.wsg))
}

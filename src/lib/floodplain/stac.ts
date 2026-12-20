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
export const FLOODPLAIN_CREDIT =
  'Floodplain change: New Graph Environment stac-floodplains-bc (CC BY 4.0); IO LULC (CC BY 4.0, modified); MRDEM-30 (OGL-Canada); FWA (OGL-BC)'
export const FLOODPLAIN_CATALOGUE_PAGE = 'https://www.newgraphenvironment.com/stac_floodplains_bc/'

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

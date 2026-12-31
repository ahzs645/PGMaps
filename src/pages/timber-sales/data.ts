import bbox from '@turf/bbox'
import { formatDate, formatNumber } from '@/lib/format'

type Polygon = GeoJSON.Polygon | GeoJSON.MultiPolygon
export type Bounds = [number, number, number, number]

export const businessAreas: Record<string, string> = {
  TBA: 'Babine',
  TCC: 'Cariboo-Chilcotin',
  TCH: 'Chinook',
  TKA: 'Kamloops',
  TKO: 'Kootenay',
  TOC: 'Okanagan-Columbia',
  TPL: 'Peace-Liard',
  TPG: 'Prince George',
  TST: 'Seaward-tlasta',
  TSK: 'Skeena',
  TSG: 'Strait of Georgia',
  TSN: 'Stuart-Nechako',
}

export const quarterColors: Record<string, string> = {
  Q1: '#00796b',
  Q2: '#b45309',
  Q3: '#2563eb',
  Q4: '#9333ea',
}
export const authorityColor = '#e11d48'

function wfs(layer: string, fields: string, limit: number, filter?: string) {
  const type = 'WHSE_FOREST_TENURE.' + layer
  const params = new URLSearchParams({
    service: 'WFS',
    version: '1.0.0',
    request: 'GetFeature',
    typeName: 'pub:' + type,
    outputFormat: 'json',
    srsName: 'EPSG:4326',
    maxFeatures: String(limit),
    propertyName: fields,
  })
  if (filter) params.set('CQL_FILTER', filter)
  return 'https://openmaps.gov.bc.ca/geo/pub/' + type + '/ows?' + params
}

// The rolling schedule is Access Only. Query the source in the browser, never mirror it.
export const scheduleUrl = wfs(
  'BCTS_SALES_SCHEDULE_SV',
  'SHAPE,LICENCE_ID,BLOCK_ID,AUCTION_DATE,AUCTION_STATUS,AUCTION_QUARTER,AUCTION_FISCAL,DIVI_SHORT_CODE,FIELD_TEAM,LICN_CATEGORY_ID,LINC_CERT_LEVEL_ID,GEOGRAPHIC_LOCATION,BLOCK_VOLUME,BLAL_MERCH_HA_AREA,SPECIES_COMPOSITION,YARDING_SYSTEM,SILVICULTURE_SYSTEM',
  5000,
)

export function licenceId(value: string | null) {
  const id = value?.trim().toUpperCase()
  return id && /^(?:[A-Z]{2}\d{4}|[A-Z]\d{5})$/.test(id) ? id : null
}

export function authorityUrl(id: string) {
  if (licenceId(id) !== id) throw new Error('Invalid timber sale licence.')
  return wfs(
    'FTEN_HARVEST_AUTH_POLY_SVW',
    'GEOMETRY,FOREST_FILE_ID,HARVEST_AUTH_SKEY,FILE_TYPE_DESCRIPTION,FILE_TYPE_CODE,LIFE_CYCLE_STATUS_CODE,CLIENT_NAME,ISSUE_DATE,CURRENT_EXPIRY_DATE_CALC,ADMIN_DISTRICT_NAME,BCTS_ORG_UNIT_NAME,TIMBER_MARK_PRIME,LOCATION',
    100,
    `FOREST_FILE_ID='${id}'`,
  )
}

export function resultUrl(id: string) {
  if (licenceId(id) !== id) throw new Error('Invalid timber sale licence.')
  return 'https://www.for.gov.bc.ca/pscripts/mof/wapr/bcts02/results.asp?timbersale=' + id
}

function text(value: unknown) {
  return typeof value === 'string' ? value.trim() : ''
}

function measure(value: unknown) {
  return typeof value === 'number' && Number.isFinite(value) && value >= 0 ? value : null
}

// GeoServer returns calendar dates like 2026-10-01Z. Keep the day independent of browser time zone.
function day(value: unknown) {
  const stamp = text(value).slice(0, 10)
  if (!/^\d{4}-\d{2}-\d{2}$/.test(stamp) || !Number.isFinite(Date.parse(stamp))) return ''
  return new Date(stamp).toISOString().startsWith(stamp) ? stamp : ''
}

export function saleDate(value: string) {
  return formatDate(value, { timeZone: 'UTC', fallback: 'Unreported' })
}

export function quantity(value: number | null, unit: 'm³' | 'ha') {
  return value == null ? 'Unreported' : `${formatNumber(value, { maximumFractionDigits: 2 })} ${unit}`
}

function polygons(input: unknown) {
  const data = input as {
    type?: string
    features?: GeoJSON.Feature<Polygon, Record<string, unknown>>[]
    numberMatched?: number
    totalFeatures?: number
    numberReturned?: number
  }
  if (data?.type !== 'FeatureCollection' || !Array.isArray(data.features)) throw new Error('Invalid DataBC response.')
  const count = data.numberMatched ?? data.totalFeatures
  if (count !== data.features.length || (data.numberReturned != null && data.numberReturned !== count)) {
    throw new Error('Incomplete DataBC response. Retry to load the full set of polygons.')
  }
  return data.features.map(({ geometry, properties }) => {
    if (!properties || (geometry?.type !== 'Polygon' && geometry?.type !== 'MultiPolygon'))
      throw new Error('Missing polygon or attributes.')
    const parts = geometry.type === 'Polygon' ? [geometry.coordinates] : geometry.coordinates
    if (
      !parts.length ||
      parts.some(
        (part) =>
          !part.length ||
          part.some(
            (ring) =>
              ring.length < 4 ||
              ring[0][0] !== ring[ring.length - 1][0] ||
              ring[0][1] !== ring[ring.length - 1][1] ||
              ring.some(
                ([x, y]) => !Number.isFinite(x) || !Number.isFinite(y) || x < -141 || x > -113 || y < 47 || y > 61,
              ),
          ),
      )
    ) {
      throw new Error('Invalid B.C. polygon coordinates.')
    }
    return { geometry, properties, bounds: bbox(geometry) as Bounds }
  })
}

export function extent(items: { bounds: Bounds }[]): Bounds | null {
  if (!items.length) return null
  const bounds: Bounds = [Infinity, Infinity, -Infinity, -Infinity]
  for (const {
    bounds: [w, s, e, n],
  } of items) {
    bounds[0] = Math.min(w, bounds[0])
    bounds[1] = Math.min(s, bounds[1])
    bounds[2] = Math.max(e, bounds[2])
    bounds[3] = Math.max(n, bounds[3])
  }
  return bounds
}

export interface Block {
  id: string
  bounds: Bounds
  geometry: Polygon
  volume: number | null
  hectares: number | null
  species: string
  yarding: string
  silviculture: string
}

export interface Sale {
  id: string
  location: string
  team: string
  area: string
  quarter: string
  period: string
  date: string
  status: string
  category: string
  certification: string
  blocks: Block[]
  bounds: Bounds
  volume: number | null
  hectares: number | null
}

export function parseSchedule(input: unknown): Sale[] {
  const sales = new Map<string, Sale>()
  for (const { properties: p, geometry, bounds } of polygons(input)) {
    const id = licenceId(text(p.LICENCE_ID))
    const blockId = text(p.BLOCK_ID)
    if (!id || !blockId) throw new Error('Missing licence or block identifier.')
    const date = day(p.AUCTION_DATE)
    const quarter = text(p.AUCTION_QUARTER)
    const period = quarter && p.AUCTION_FISCAL ? `FY ${p.AUCTION_FISCAL} · ${quarter}` : 'Unreported'
    const area = text(p.DIVI_SHORT_CODE)
    const sale: Sale = sales.get(id) ?? {
      id,
      area,
      date,
      quarter,
      period,
      bounds,
      blocks: [],
      volume: 0,
      hectares: 0,
      location: text(p.GEOGRAPHIC_LOCATION),
      team: text(p.FIELD_TEAM),
      status: text(p.AUCTION_STATUS),
      category: text(p.LICN_CATEGORY_ID),
      certification: text(p.LINC_CERT_LEVEL_ID),
    }
    if (sale.blocks.some((block) => block.id === blockId)) throw new Error(`Duplicate scheduled block for ${id}.`)
    if (sale.date !== date || sale.area !== area || sale.period !== period || sale.status !== text(p.AUCTION_STATUS)) {
      throw new Error(`Conflicting auction records for ${id}.`)
    }
    const volume = measure(p.BLOCK_VOLUME)
    const hectares = measure(p.BLAL_MERCH_HA_AREA)
    sale.blocks.push({
      id: blockId,
      geometry,
      bounds,
      volume,
      hectares,
      species: text(p.SPECIES_COMPOSITION),
      yarding: text(p.YARDING_SYSTEM),
      silviculture: text(p.SILVICULTURE_SYSTEM),
    })
    // An unreported block is not a zero. Keep both totals independent.
    sale.volume = volume == null || sale.volume == null ? null : sale.volume + volume
    sale.hectares = hectares == null || sale.hectares == null ? null : sale.hectares + hectares
    sales.set(id, sale)
  }
  return [...sales.values()]
    .map((sale) => ({ ...sale, bounds: extent(sale.blocks)! }))
    .sort((a, b) => a.date.localeCompare(b.date) || a.id.localeCompare(b.id))
}

export function parseAuthorities(input: unknown, id: string) {
  return polygons(input)
    .map(({ properties: p, geometry, bounds }) => {
      if (text(p.FOREST_FILE_ID) !== id) throw new Error('Mismatched licence in harvesting authority response.')
      return {
        key: String(p.HARVEST_AUTH_SKEY),
        geometry,
        bounds,
        type: text(p.FILE_TYPE_DESCRIPTION),
        code: text(p.FILE_TYPE_CODE),
        status: text(p.LIFE_CYCLE_STATUS_CODE),
        holder: text(p.CLIENT_NAME),
        district: text(p.ADMIN_DISTRICT_NAME),
        office: text(p.BCTS_ORG_UNIT_NAME),
        mark: text(p.TIMBER_MARK_PRIME),
        location: text(p.LOCATION),
        issued: day(p.ISSUE_DATE),
        expires: day(p.CURRENT_EXPIRY_DATE_CALC),
      }
    })
    .filter((record) => /^(A|B)2[013]$/.test(record.code) || /\bTSL\b|timber sale/i.test(record.type))
}
export type Authority = ReturnType<typeof parseAuthorities>[number]

export function filterSales(sales: Sale[], query: string, area: string, period: string) {
  const term = query.trim().toUpperCase()
  return sales.filter(
    (sale) =>
      (!area || sale.area === area) &&
      (!period || sale.period === period) &&
      (!term ||
        [
          sale.id,
          sale.location,
          sale.team,
          sale.area,
          businessAreas[sale.area],
          ...sale.blocks.map((block) => block.id),
        ].some((value) => value?.toUpperCase().includes(term))),
  )
}

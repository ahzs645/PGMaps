import { geometryBounds, type BBox } from '@pgmaps/geo-toolkit/calculations'
import { formatNumber } from '@pgmaps/geo-toolkit/format'
import { toCsv } from '@pgmaps/geo-toolkit/export'
import GeoJSONReader from 'jsts/org/locationtech/jts/io/GeoJSONReader.js'
import GeometryFactory from 'jsts/org/locationtech/jts/geom/GeometryFactory.js'
import InteriorPointArea from 'jsts/org/locationtech/jts/algorithm/InteriorPointArea.js'
import bboxPolygon from '@turf/bbox-polygon'
import booleanIntersects from '@turf/boolean-intersects'

export const dashboardUrl = 'https://governmentofbc.maps.arcgis.com/apps/dashboards/dcb7f87d8f45434bb1801e00b6256e1e'
const warehouse = 'https://maps.gov.bc.ca/arcgis/rest/services/whse/bcgw_pub_whse_'
export const layers = {
  blocks: warehouse + 'forest_tenure/MapServer/31',
  offices: warehouse + 'admin_boundaries/MapServer/15',
  areas: warehouse + 'forest_tenure/MapServer/24',
}
export type Layer = keyof typeof layers
type Polygon = GeoJSON.Polygon | GeoJSON.MultiPolygon
interface Fields {
  OBJECTID: number
  DIVI_SHORT_CODE: string
  FIELD_TEAM: string | null
  LICENCE_ID: string | null
  BLOCK_ID: string
  LICN_CATEGORY_ID: string | null
  LINC_CERT_LEVEL_ID: string | null
  GEOGRAPHIC_LOCATION: string | null
  BLAL_MERCH_HA_AREA: number | null
  BLOCK_VOLUME: number | null
  AUCTION_FISCAL: number | null
  AUCTION_QUARTER: string | null
  AUCTION_DATE: number | null
  AUC_QUART_MONTH: string | null
  AUCTION_STATUS: string | null
  SILVICULTURE_SYSTEM: string | null
  YARDING_SYSTEM: string | null
  PIECE_SIZE: number | null
  SPECIES_COMPOSITION: string | null
}
interface OfficeFields {
  OBJECTID: number
  BUSINESS_AREA_DIVISION_CODE: string
  BCTS_NAME: string
}
interface AreaFields {
  OBJECTID: number
  BUSINESS_AREA_DIVISION_CODE: string
  OPERATING_AREA_NAME: string
  TIMBER_SALES_OFFICE_NAME: string
  FIELD_TEAM: string | null
  FEATURE_AREA_SQM: number | null
}

type Properties = { blocks: Fields; offices: OfficeFields; areas: AreaFields }
export type Shape<K extends Layer> = Omit<GeoJSON.Feature<Polygon, Properties[K]>, 'bbox'> & {
  bbox: BBox
  anchor: [number, number]
}
export type Block = Shape<'blocks'>
export type Area = Shape<'areas'>
export type Office = Shape<'offices'>
export const officeColors: Record<string, string> = {
  TBA: '#437a75',
  TCC: '#d9d78c',
  TCH: '#bf7860',
  TKA: '#72231f',
  TKO: '#afbfa2',
  TOC: '#5a9bc8',
  TPL: '#89a6a6',
  TPG: '#99905c',
  TST: '#414b8c',
  TSK: '#a664a0',
  TSG: '#cca876',
  TSN: '#8ea981',
}
export const officeName = (p: OfficeFields) => p.BCTS_NAME.replace(' Timber Sales Business Area', '')
export const missing = 'Unspecified'
export const quarterColors: Record<string, string> = { Q1: '#0284c7', Q2: '#d97706', Q3: '#159669', Q4: '#bd459d' }
export const quarterColor = (quarter: string) => quarterColors[quarter] ?? '#64748b'
export const periodKey = (p: Fields) => `${p.AUCTION_FISCAL ?? '—'} ${p.AUCTION_QUARTER ?? missing}`
export const number = (value: number | null) => formatNumber(value, { maximumFractionDigits: 2, fallback: '—' })
export const date = (value: number | null) =>
  value == null || !Number.isFinite(value) ? '' : new Date(value).toISOString().slice(0, 10)
export const blockName = (p: Fields) => `${p.LICENCE_ID ?? missing} / ${p.BLOCK_ID}`

// Use the three public web-map layers. Only the context boundaries are generalized.
// Keep block geometry and reported volumes independent of the display zoom.
export async function loadLayer<K extends Layer>(layer: K, signal: AbortSignal): Promise<Shape<K>[]> {
  const reader = new GeoJSONReader(new GeometryFactory())
  const rows: Shape<K>[] = []
  const seen = new Set<number>()
  const limit = 1000
  for (;;) {
    const query = new URLSearchParams({
      f: 'geojson',
      where: '1=1',
      outFields: '*',
      outSR: '4326',
      orderByFields: 'OBJECTID',
      resultOffset: String(rows.length),
      resultRecordCount: String(limit),
    })
    if (layer !== 'blocks') query.set('maxAllowableOffset', layer === 'offices' ? '0.003' : '0.0005')
    const response = await fetch(`${layers[layer]}/query?${query}`, {
      signal: AbortSignal.any([signal, AbortSignal.timeout(45000)]),
    })
    if (!response.ok) throw Error(`BCGW returned HTTP ${response.status}.`)
    const page = await response.json()
    if (page?.type !== 'FeatureCollection' || !Array.isArray(page.features))
      throw Error(page?.error?.message ?? 'BCGW returned an invalid response.')
    for (const feature of page.features as GeoJSON.Feature<Polygon, Properties[K]>[]) {
      const p = feature?.properties
      const bbox = geometryBounds(feature?.geometry)
      if (
        !Number.isInteger(p?.OBJECTID) ||
        !bbox ||
        !['Polygon', 'MultiPolygon'].includes(feature.geometry.type) ||
        (layer === 'blocks'
          ? !(
              typeof (p as Fields).BLOCK_ID === 'string' &&
              typeof (p as Fields).DIVI_SHORT_CODE === 'string' &&
              'AUCTION_QUARTER' in p &&
              'BLOCK_VOLUME' in p &&
              'LICENCE_ID' in p
            )
          : !(
              'BUSINESS_AREA_DIVISION_CODE' in p && (layer === 'areas' ? 'OPERATING_AREA_NAME' in p : 'BCTS_NAME' in p)
            ))
      )
        throw Error('Unexpected BCGW layer schema or missing geometry.')
      if (seen.has(p.OBJECTID)) throw Error('BCGW returned overlapping pages. Refresh to try again.')
      seen.add(p.OBJECTID)
      // A bounding-box centre can fall in another office or between parts of a block.
      const point = InteriorPointArea.getInteriorPoint(reader.read(feature.geometry))
      if (!point) throw Error('BCGW returned an empty polygon.')
      rows.push({ ...feature, bbox, anchor: [point.x, point.y] })
    }
    const more = page.exceededTransferLimit ?? page.properties?.exceededTransferLimit
    if (!more && page.features.length < limit) return rows
    if (!page.features.length) throw Error('BCGW returned an incomplete layer.')
  }
}

export interface Filters {
  office: string
  area: string
  licence: string
  fiscal: string
  categories: string[]
  quarters: string[]
  search: string
}
export const initialFilters: Filters = {
  office: '',
  area: '',
  licence: '',
  fiscal: '',
  categories: [],
  quarters: [],
  search: '',
}

// There is no operating area key on sales. That selector navigates the map, as in the ArcGIS dashboard.
export function filterBlocks(blocks: Block[], filters: Filters) {
  const { office, licence, fiscal, categories, quarters } = filters
  const query = filters.search.trim().toLowerCase()
  return blocks.filter(
    ({ properties: p }) =>
      (!office || p.DIVI_SHORT_CODE === office) &&
      (!licence || p.LICENCE_ID === licence) &&
      (!fiscal || String(p.AUCTION_FISCAL) === fiscal) &&
      (!categories.length || categories.includes(p.LICN_CATEGORY_ID ?? missing)) &&
      (!quarters.length || quarters.includes(p.AUCTION_QUARTER ?? missing)) &&
      (!query ||
        [p.LICENCE_ID, p.BLOCK_ID, p.DIVI_SHORT_CODE, p.FIELD_TEAM, p.GEOGRAPHIC_LOCATION]
          .join(' ')
          .toLowerCase()
          .includes(query)),
  )
}

export function inView(blocks: Block[], bounds: BBox | null) {
  if (!bounds) return blocks
  const [west, south, east, north] = bounds
  const view = bboxPolygon(bounds)
  return blocks.filter((block) => {
    const [w, s, e, n] = block.bbox
    if (e < west || w > east || n < south || s > north) return false
    // Only edge cases require intersecting the actual polygon, including holes and separate parts.
    return (w >= west && e <= east && s >= south && n <= north) || booleanIntersects(block, view)
  })
}

export function totals(blocks: Block[]) {
  const licences = new Set<string>()
  let volume = 0,
    reported = 0
  for (const { properties: p } of blocks) {
    if (p.LICENCE_ID) licences.add(p.LICENCE_ID)
    if (p.BLOCK_VOLUME != null && Number.isFinite(p.BLOCK_VOLUME)) {
      volume += p.BLOCK_VOLUME
      reported++
    }
  }
  return {
    licences: licences.size,
    blocks: blocks.length,
    volume: reported ? volume : null,
    unreported: blocks.length - reported,
  }
}

export function byPeriod(blocks: Block[]) {
  const groups = new Map<string, Block[]>()
  for (const block of blocks) {
    const key = periodKey(block.properties)
    if (!groups.has(key)) groups.set(key, [])
    groups.get(key)!.push(block)
  }
  return [...groups.entries()]
    .sort(([a], [b]) => a.localeCompare(b))
    .map(([key, rows]) => {
      const p = rows[0].properties
      return {
        key,
        quarter: p.AUCTION_QUARTER ?? missing,
        fiscal: p.AUCTION_FISCAL,
        months: p.AUC_QUART_MONTH,
        ...totals(rows),
      }
    })
}

export function blockCsv(blocks: Block[]) {
  const rows = blocks.map(({ properties: p }) => ({ ...p, AUCTION_DATE: date(p.AUCTION_DATE) }))
  return toCsv(
    [
      'LICENCE_ID',
      'BLOCK_ID',
      'DIVI_SHORT_CODE',
      'FIELD_TEAM',
      'GEOGRAPHIC_LOCATION',
      'AUCTION_FISCAL',
      'AUCTION_QUARTER',
      'AUC_QUART_MONTH',
      'AUCTION_DATE',
      'AUCTION_STATUS',
      'LICN_CATEGORY_ID',
      'LINC_CERT_LEVEL_ID',
      'BLOCK_VOLUME',
      'BLAL_MERCH_HA_AREA',
      'PIECE_SIZE',
      'SILVICULTURE_SYSTEM',
      'SPECIES_COMPOSITION',
      'YARDING_SYSTEM',
      'OBJECTID',
    ],
    rows,
    { bom: true },
  )
}

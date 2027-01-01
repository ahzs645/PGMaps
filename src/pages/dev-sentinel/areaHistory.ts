import polygonClipping, { type MultiPolygon } from 'polygon-clipping'
import proj4 from 'proj4'
import { BC_ALBERS } from '@/lib/geo/projectedCrs'
import { bboxOf, multiPolygonArea, squareMetresToHa, toMultiPolygon } from '../dev-avast/geometry'
import type { HistoryEvent } from './bcHistory'

type AreaGeometry = GeoJSON.Polygon | GeoJSON.MultiPolygon
type Kind = 'fire' | 'harvest'
type Coverage = { affectedHa: number; share: number }

export type AreaEvent = HistoryEvent &
  Coverage & {
    startYear: number | null
    endYear: number | null
    /** Only the intersecting part, in longitude/latitude. For transient display. */
    geometry: GeoJSON.MultiPolygon
  }

export type AreaResult = Coverage & {
  events: AreaEvent[]
  latestYear: number | null
  truncated: boolean
  error: string | null
}

export type AreaHistory = { areaHa: number; fire: AreaResult; harvest: AreaResult }

const albers = proj4('EPSG:4326', BC_ALBERS)
const limit = 250
const layers = {
  fire: {
    name: 'WHSE_LAND_AND_NATURAL_RESOURCE.PROT_HISTORICAL_FIRE_POLYS_SP',
    fields: 'OBJECTID,FIRE_NUMBER,FIRE_LABEL,FIRE_YEAR,CREATION_METHOD,SHAPE',
  },
  harvest: {
    name: 'WHSE_FOREST_VEGETATION.VEG_CONSOLIDATED_CUT_BLOCKS_SP',
    fields:
      'OBJECTID,VCCB_SYSID,HARVEST_MID_YEAR_CALENDAR,HARVEST_START_YEAR_CALENDAR,HARVEST_START_DATE,HARVEST_END_DATE,DATA_SOURCE,SHAPE',
  },
}

// DataBC's native grid is millimetres. Snap both operands to it so two
// independently projected copies of a shared edge agree in the sweep line.
function millimetres([x, y]: [number, number]): [number, number] {
  return [Math.round(x * 1000) / 1000, Math.round(y * 1000) / 1000]
}

function prepare(geometry: AreaGeometry) {
  const parts = toMultiPolygon(geometry)
  let inRegion = true
  for (const polygon of parts) {
    if (!polygon.length) throw new RangeError('Choose a polygon with a positive area.')
    for (const ring of polygon) {
      if (ring.length < 4 || ring[0][0] !== ring[ring.length - 1][0] || ring[0][1] !== ring[ring.length - 1][1]) {
        throw new RangeError('Choose a closed polygon with at least three corners.')
      }
      for (let i = 0; i < ring.length; i++) {
        const [lng, lat] = ring[i]
        if (!Number.isFinite(lng) || !Number.isFinite(lat) || Math.abs(lng) > 180 || Math.abs(lat) > 90) {
          throw new RangeError('The polygon has invalid coordinates.')
        }
        if (lng < -140 || lng > -114 || lat < 48 || lat > 60.1) inRegion = false
        ring[i] = millimetres(albers.forward([lng, lat]))
      }
    }
  }
  // Dissolve overlapping input parts before measuring the denominator.
  const shape = parts.length ? polygonClipping.union(parts) : []
  const hectares = squareMetresToHa(multiPolygonArea(shape))
  if (!Number.isFinite(hectares) || hectares <= 0) throw new RangeError('Choose a polygon with a positive area.')
  return { shape, hectares, inRegion }
}

export function areaHa(geometry: AreaGeometry) {
  return prepare(geometry).hectares
}

function year(value: unknown): number | null {
  const n = typeof value === 'string' && /^\d{4}-\d{2}-\d{2}/.test(value) ? Number(value.slice(0, 4)) : value
  return typeof n === 'number' && Number.isInteger(n) && n >= 1800 && n <= new Date().getUTCFullYear() ? n : null
}

const text = (s: unknown) => (typeof s === 'string' && s.trim() ? s.trim() : null)

function describe(kind: Kind, p: Record<string, unknown>) {
  if (kind === 'fire') {
    const fireYear = year(p.FIRE_YEAR)
    return {
      id: text(p.FIRE_LABEL) ?? text(p.FIRE_NUMBER) ?? String(p.OBJECTID),
      year: fireYear,
      startYear: fireYear,
      endYear: null,
      basis: 'Fire perimeter',
      source: text(p.CREATION_METHOD),
    }
  }
  const midpoint = year(p.HARVEST_MID_YEAR_CALENDAR)
  const startYear = year(p.HARVEST_START_YEAR_CALENDAR) ?? year(p.HARVEST_START_DATE)
  return {
    id: String(p.VCCB_SYSID ?? p.OBJECTID),
    year: midpoint ?? startYear,
    startYear,
    endYear: year(p.HARVEST_END_DATE),
    basis: midpoint ? 'Harvest midpoint' : startYear ? 'Harvest start' : 'Cutblock',
    source: text(p.DATA_SOURCE),
  }
}

function unavailable(error: string): AreaResult {
  return { events: [], affectedHa: 0, share: 0, latestYear: null, truncated: false, error }
}

type Selection = ReturnType<typeof prepare>
type Collection = {
  crs?: { properties?: { name?: string } }
  numberMatched?: number | string
  features: { properties: Record<string, unknown>; geometry: AreaGeometry }[]
}

function summarize(data: Collection, kind: Kind, selection: Selection, signal: AbortSignal): AreaResult {
  if (!Array.isArray(data?.features)) return unavailable('Invalid DataBC response.')
  const crs = data.crs?.properties?.name
  if (crs && !crs.endsWith(':3005')) return unavailable('Unexpected DataBC coordinate system.')
  const events: AreaEvent[] = []
  const pieces: MultiPolygon[] = []
  const coverage = (shape: MultiPolygon) => {
    const affectedHa = Math.min(selection.hectares, squareMetresToHa(multiPolygonArea(shape)))
    return { affectedHa, share: affectedHa / selection.hectares }
  }
  for (const feature of data.features) {
    signal.throwIfAborted()
    const shape = toMultiPolygon(feature?.geometry).map((polygon) => polygon.map((ring) => ring.map(millimetres)))
    if (feature?.properties?.OBJECTID == null || !shape.length)
      return unavailable('Incomplete DataBC geometry or attributes.')
    // An overlay failure is an error, not an empty result. Keep holes and discard edge-only contacts.
    const clipped = polygonClipping.intersection(selection.shape, shape)
    const overlap = coverage(clipped)
    if (!overlap.affectedHa) continue
    pieces.push(clipped)
    events.push({
      ...describe(kind, feature.properties),
      ...overlap,
      geometry: {
        type: 'MultiPolygon',
        coordinates: clipped.map((poly) => poly.map((ring) => ring.map((p) => albers.inverse(p)))),
      },
    })
  }
  events.sort((a, b) => (b.year ?? 0) - (a.year ?? 0) || b.affectedHa - a.affectedHa)
  const matched = Number(data.numberMatched)
  // One footprint per source even after repeated fires or harvests in the same place.
  const combined = pieces.length ? polygonClipping.union(pieces[0], ...pieces.slice(1)) : []
  return {
    events,
    ...coverage(combined),
    latestYear: events[0]?.year ?? null,
    truncated: Number.isFinite(matched) ? matched > data.features.length : data.features.length >= limit,
    error: null,
  }
}

async function query(kind: Kind, bounds: string, selection: Selection, signal: AbortSignal) {
  const layer = layers[kind]
  // The service's projected bbox selects candidates. Clip to the actual shape locally.
  const params = new URLSearchParams({
    service: 'WFS',
    version: '2.0.0',
    request: 'GetFeature',
    typeNames: 'pub:' + layer.name,
    outputFormat: 'application/json',
    srsName: 'EPSG:3005',
    propertyName: layer.fields,
    count: String(limit),
    CQL_FILTER: `BBOX(SHAPE,${bounds},'EPSG:3005')`,
  })
  const timeout = AbortSignal.timeout(30000)
  try {
    // Consolidated cutblocks are Access Only. Never write the source geometry to storage.
    const response = await fetch(`https://openmaps.gov.bc.ca/geo/pub/ows?${params}`, {
      signal: AbortSignal.any([signal, timeout]),
      cache: 'no-store',
    })
    if (!response.ok) return unavailable(`DataBC returned HTTP ${response.status}.`)
    const data: Collection = await response.json()
    signal.throwIfAborted()
    try {
      return summarize(data, kind, selection, signal)
    } catch {
      return unavailable('Could not intersect a DataBC polygon with this area.')
    }
  } catch {
    signal.throwIfAborted()
    return unavailable(timeout.aborted ? 'DataBC timed out. Try a smaller area.' : 'Could not load DataBC polygons.')
  }
}

function invalidSelection(selection: Selection) {
  const [west, south, east, north] = bboxOf(selection.shape)
  if (!selection.inRegion) return 'Records cover British Columbia only.'
  return east - west > 50000 || north - south > 50000 ? 'Choose an area no more than 50 km across.' : null
}

export function validateArea(polygon: GeoJSON.Polygon): string | null {
  try {
    return invalidSelection(prepare(polygon))
  } catch {
    return 'Draw a closed polygon with a positive area.'
  }
}

/** One WFS query per source. Shares are fractions of the selected area (0–1).
 * On truncation, area and latest year describe only the returned records.
 * An error leaves coverage unknown. Never combine the two sources by addition. */
export async function lookupAreaHistory(geometry: AreaGeometry, signal: AbortSignal): Promise<AreaHistory> {
  signal.throwIfAborted()
  const selection = prepare(geometry)
  const [w, s, e, n] = bboxOf(selection.shape)
  const message = invalidSelection(selection)
  if (message) {
    return { areaHa: selection.hectares, fire: unavailable(message), harvest: unavailable(message) }
  }
  const bounds = [Math.floor(w), Math.floor(s), Math.ceil(e), Math.ceil(n)].join(',')
  const [fire, harvest] = await Promise.all([
    query('fire', bounds, selection, signal),
    query('harvest', bounds, selection, signal),
  ])
  signal.throwIfAborted()
  return { areaHa: selection.hectares, fire, harvest }
}

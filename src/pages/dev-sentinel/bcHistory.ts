import proj4 from 'proj4'
import { BC_ALBERS } from '@/lib/geo/projectedCrs'

/** DataBC historical fire perimeters (OGL–BC) and consolidated cutblocks (Access Only).
 * Query just the attributes needed for the selected point, never the cutblock geometry.
 * A point-in-polygon match does not establish burn severity or tree removal at that pixel. */
const layers = {
  fire: {
    name: 'WHSE_LAND_AND_NATURAL_RESOURCE.PROT_HISTORICAL_FIRE_POLYS_SP',
    fields: 'FIRE_LABEL,FIRE_NUMBER,FIRE_YEAR,CREATION_METHOD,OBJECTID',
  },
  harvest: {
    name: 'WHSE_FOREST_VEGETATION.VEG_CONSOLIDATED_CUT_BLOCKS_SP',
    fields: 'VCCB_SYSID,HARVEST_MID_YEAR_CALENDAR,HARVEST_START_YEAR_CALENDAR,DATA_SOURCE,OBJECTID',
  },
}
type Kind = keyof typeof layers
export type HistoryEvent = { id: string; year: number | null; basis: string; source: string | null }
export type HistoryResult = { events: HistoryEvent[]; error: string | null; truncated: boolean }
export type History = Record<Kind, HistoryResult>

const limit = 50
const text = (v: unknown) => (typeof v === 'string' && v.trim() ? v.trim() : null)
const year = (v: unknown) =>
  typeof v === 'number' && Number.isInteger(v) && v >= 1800 && v <= new Date().getUTCFullYear() ? v : null

function event(kind: Kind, p: Record<string, unknown>): HistoryEvent {
  if (kind === 'fire') {
    return {
      id: text(p.FIRE_LABEL) ?? text(p.FIRE_NUMBER) ?? String(p.OBJECTID),
      year: year(p.FIRE_YEAR),
      basis: 'Fire perimeter',
      source: text(p.CREATION_METHOD),
    }
  }
  // A cutblock can span multiple calendar years. Keep the date convention visible.
  const mid = year(p.HARVEST_MID_YEAR_CALENDAR)
  const start = year(p.HARVEST_START_YEAR_CALENDAR)
  return {
    id: String(p.VCCB_SYSID ?? p.OBJECTID),
    year: mid ?? start,
    basis: mid ? 'Harvest midpoint' : start ? 'Harvest start' : 'Cutblock',
    source: text(p.DATA_SOURCE),
  }
}

const unavailable = (error: string): HistoryResult => ({ events: [], error, truncated: false })

async function query(kind: Kind, point: string, signal: AbortSignal): Promise<HistoryResult> {
  const layer = layers[kind]
  const params = new URLSearchParams({
    service: 'WFS',
    version: '2.0.0',
    request: 'GetFeature',
    typeNames: `pub:${layer.name}`,
    outputFormat: 'application/json',
    count: String(limit),
    propertyName: layer.fields,
    CQL_FILTER: `INTERSECTS(SHAPE,POINT(${point}))`,
  })
  try {
    const response = await fetch(`https://openmaps.gov.bc.ca/geo/pub/ows?${params}`, {
      signal: AbortSignal.any([signal, AbortSignal.timeout(15000)]),
    })
    if (!response.ok) return unavailable(`DataBC returned HTTP ${response.status}.`)
    const data = await response.json()
    if (!Array.isArray(data?.features)) return unavailable('Invalid DataBC response.')
    const events: HistoryEvent[] = []
    for (const feature of data.features) {
      if (feature?.properties?.OBJECTID == null) return unavailable('Incomplete DataBC record.')
      events.push(event(kind, feature.properties))
    }
    events.sort((a, b) => (b.year ?? 0) - (a.year ?? 0))
    return {
      events,
      error: null,
      truncated: typeof data.numberMatched === 'number' ? data.numberMatched > events.length : events.length >= limit,
    }
  } catch {
    signal.throwIfAborted()
    return unavailable('Could not load DataBC records.')
  }
}

/** Two bounded queries, independent failure states. Coordinates are longitude first.
 * WFS interprets CQL geometry literals in the layer's native BC Albers metres. */
export async function lookupHistory(lng: number, lat: number, signal: AbortSignal): Promise<History> {
  signal.throwIfAborted()
  // A coarse envelope avoids sending coordinates outside the province's extent.
  if (!(lng >= -140 && lng <= -114 && lat >= 48 && lat <= 60.1)) {
    const message = 'Records cover British Columbia only.'
    return { fire: unavailable(message), harvest: unavailable(message) }
  }
  const [x, y] = proj4('EPSG:4326', BC_ALBERS, [lng, lat])
  const point = `${x.toFixed(2)} ${y.toFixed(2)}`
  const [fire, harvest] = await Promise.all([query('fire', point, signal), query('harvest', point, signal)])
  signal.throwIfAborted()
  return { fire, harvest }
}

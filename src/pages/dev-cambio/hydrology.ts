import {
  createStreamSegment,
  createFlowGauge,
  type StreamSegment as Stream,
  type FlowGauge as Gauge,
} from '@pgmaps/geo-toolkit/hydrology'
import type { CurrentStationAttributes } from '@/maps/pgdata/floodData'

export {
  isStreamSegment as isStream,
  hydrologyKey as itemKey,
  hydrologyLocation as locationOf,
  parseHydrologyGeoJSON as readLocalFile,
  type StreamSegment as Stream,
  type FlowGauge as Gauge,
  type HydrologyFeature as Item,
} from '@pgmaps/geo-toolkit/hydrology'

const number = (v: unknown) => (typeof v === 'number' && Number.isFinite(v) ? v : null)
const positive = (v: unknown) => (number(v) !== null && Number(v) >= 0 ? Number(v) : null)
const label = (v: unknown) => (typeof v === 'string' ? v.trim() : '')
type Fields = Record<string, unknown>
export function fromFwa(feature: GeoJSON.Feature<GeoJSON.LineString, Fields>): Stream | null {
  const p = feature?.properties
  if (!p || feature.geometry?.type !== 'LineString' || !Array.isArray(feature.geometry.coordinates)) return null
  const slope = number(p.gradient)
  const area = positive(p.upstream_area_ha)
  // FWA measures increase away from the mouth. Reverse once at the boundary,
  // including Z, so the profile and symbol orientation agree with the export.
  return createStreamSegment([...feature.geometry.coordinates].reverse(), {
    id: p.linear_feature_id,
    name: p.gnis_name,
    order: p.stream_order,
    lengthM: p.length_metre,
    gradientPct: slope == null ? null : slope * 100,
    upstreamKm2: area == null ? null : area / 100,
    group: p.watershed_group_code,
    routeId: p.blue_line_key,
    downstreamMeasureM: p.downstream_route_measure,
  })
}

export function fromRfc(p: CurrentStationAttributes): Gauge | null {
  const reading = label(p?.Current_Reading_)
  const height = reading.match(/\bH\s*=\s*([-+\d.]+)\s*\(m\)/i)
  const flow = reading.match(/\bQ\s*=\s*([-+\d.]+)\s*\(m[3³]\/s\)/i)
  return createFlowGauge([p?.LONGITUDE, p?.LATITUDE], {
    id: p?.Station_ID,
    name: p?.Station_Name,
    updatedAt: p?.Updated_at,
    levelM: height ? Number(height[1]) : null,
    dischargeM3s: flow ? Number(flow[1]) : null,
    returnPeriod: label(p?.Return_Period).replace(/^=/, ''),
  })
}

export const ORDER_COLORS = [
  '#397d52',
  '#608f29',
  '#86a51c',
  '#aeb81b',
  '#e1bc05',
  '#f7a014',
  '#f57b15',
  '#ef5916',
  '#e44312',
  '#cf2520',
  '#a30c28',
]
export const UNKNOWN = '#64748b'
export const streamColor = (order: number | null) =>
  order ? ORDER_COLORS[Math.min(order, ORDER_COLORS.length) - 1] : UNKNOWN
export const PERIODS = [
  { label: '<1 year', color: '#1675bc', min: 0 },
  { label: '1–2 years', color: '#0b9287', min: 1 },
  { label: '2–5 years', color: '#e4930d', min: 2 },
  { label: '5–10 years', color: '#e34a3b', min: 5 },
  { label: '10+ years', color: '#9d2368', min: 10 },
  { label: 'Unclassified', color: UNKNOWN, min: -1 },
]
export function periodClass(value: string | null) {
  const text = value?.trim().toUpperCase() ?? ''
  if (/^<\s*1\s*Y$/.test(text)) return PERIODS[0]
  const match = text.match(/^>=?\s*(\d+)\s*Y$|^(\d+)(?:\s*(?:-|TO|–)\s*\d+|\+)?\s*Y$/)
  const lower = match ? Number(match[1] ?? match[2]) : -1
  return PERIODS.find((p) => p.min === lower || (p.min === 10 && lower > 10)) ?? PERIODS[5]
}
export const stale = (date: string | null, now: number) =>
  !date || !Number.isFinite(Date.parse(date)) || now - Date.parse(date) > 24 * 3600_000 || Date.parse(date) > now

export const gaugeColor = (gauge: Gauge) => periodClass(gauge.properties.returnPeriod).color

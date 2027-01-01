import { toCsv } from '@pgmaps/geo-toolkit/export'
import type { BBox } from '@pgmaps/geo-toolkit/calculations'
import type { TimelineRow } from '@pgmaps/geo-toolkit/visualizations/react'
import type { AqhiArea, History, Station } from '@/lib/airQuality/records'
import { aqhiCategory, aqhiColor, aqhiIndex, aqhiLabel } from '@/lib/airQuality/aqhi'
import { byFieldOrder, classify, FIELDS, fieldLabel, fieldUnit, isDirection, type AirView } from './views'

/** The AQHI period the map shows: the observation, or one of the four forecasts by position. */
export type Period = 'now' | '0' | '1' | '2' | '3'
export const PERIODS: Period[] = ['now', '0', '1', '2', '3']

/** A reading older than this when the page loaded is drawn as stale. */
export const STALE_HOURS = 3

export interface AirRecord {
  id: string
  kind: 'station' | 'area'
  name: string
  subtitle: string
  longitude: number
  latitude: number
  /** The view's value; `null` when the station or area publishes none. */
  value: number | null
  /** The value as shown (`10+`, `12.4`). */
  text: string
  color: string | null
  classId: string | null
  classLabel: string
  observed: number | null
  stale: boolean
  station?: Station
  area?: AqhiArea
}

const decimals = new Intl.NumberFormat('en-CA', { maximumFractionDigits: 1 })
export const formatReading = (value: number | null | undefined) => (value == null ? '—' : decimals.format(value))

export function stationRecords(view: AirView, stations: Station[], now: number): AirRecord[] {
  return stations.map((station) => {
    const value = view.field ? (station.values[view.field] ?? null) : null
    const item = classify(view, value)
    const unit = view.field ? fieldUnit(view.field, station.units) : undefined
    return {
      id: station.id,
      kind: 'station',
      name: station.name,
      subtitle: [station.city, station.owner].filter(Boolean).join(' · '),
      longitude: station.longitude,
      latitude: station.latitude,
      value,
      text: value == null ? (view.field ? 'No data' : '') : `${formatReading(value)}${unit ? ` ${unit}` : ''}`,
      color: item?.color ?? null,
      classId: item ? String(item.min) : null,
      classLabel: item?.label ?? (view.field ? view.noData : ''),
      observed: station.observed,
      stale: isStale(station.observed, now),
      station,
    }
  })
}

export function areaValue(area: AqhiArea, period: Period): { value: number | null; text: string; label: string } {
  if (period === 'now') return { value: area.value, text: area.text, label: 'Observed' }
  const forecast = area.forecasts[Number(period)]
  return { value: forecast?.value ?? null, text: forecast?.text ?? '', label: forecast?.label ?? 'Forecast' }
}

export function areaRecords(areas: AqhiArea[], period: Period, now: number): AirRecord[] {
  return areas.map((area) => {
    const { value, text } = areaValue(area, period)
    const index = aqhiIndex(value)
    const category = aqhiCategory(value)
    return {
      id: area.id,
      kind: 'area',
      name: area.name,
      subtitle: category ? `${category.label} risk` : 'Currently unavailable',
      longitude: area.longitude,
      latitude: area.latitude,
      value,
      text: index == null ? '—' : text || aqhiLabel(index),
      color: aqhiColor(value),
      classId: index == null ? null : String(index),
      classLabel: index == null ? 'Currently unavailable' : `${aqhiLabel(index)} · ${category?.label} risk`,
      observed: area.observed,
      stale: period === 'now' && isStale(area.observed, now),
      area,
    }
  })
}

export const isStale = (observed: number | null, now: number) =>
  observed == null || now - observed > STALE_HOURS * 3_600_000

/** Highest value first, then names; no-data records last. */
export function byValue(a: AirRecord, b: AirRecord): number {
  if (a.value == null || b.value == null) return a.value == null ? (b.value == null ? byName(a, b) : 1) : -1
  return b.value - a.value || byName(a, b)
}
const byName = (a: AirRecord, b: AirRecord) => a.name.localeCompare(b.name)

export function matches(record: AirRecord, search: string): boolean {
  const query = search.trim().toLowerCase()
  if (!query) return true
  const station = record.station
  return [record.name, record.subtitle, record.id, station?.city, station?.owner, station?.serial]
    .filter(Boolean)
    .some((text) => text!.toLowerCase().includes(query))
}

export function inBounds(record: AirRecord, bounds: BBox | null): boolean {
  if (!bounds) return true
  const [w, s, e, n] = bounds
  return record.longitude >= w && record.longitude <= e && record.latitude >= s && record.latitude <= n
}

export interface ClassCount {
  id: string
  label: string
  color: string
  count: number
}

/** One row per class, highest first, then the records with no value; zero-count classes stay listed. */
export function classCounts(view: AirView, records: AirRecord[]): ClassCount[] {
  const counts = new Map<string, number>()
  for (const record of records) counts.set(record.classId ?? 'none', (counts.get(record.classId ?? 'none') ?? 0) + 1)
  const rows: ClassCount[] =
    view.kind === 'aqhi'
      ? Array.from({ length: 11 }, (_, i) => {
          const index = 11 - i
          return {
            id: String(index),
            label: aqhiLabel(index),
            color: aqhiColor(index) ?? '#999',
            count: counts.get(String(index)) ?? 0,
          }
        })
      : view.classes.map((item) => ({
          id: String(item.min),
          label: item.label.replace(/ · .*$/, ''),
          color: item.color,
          count: counts.get(String(item.min)) ?? 0,
        }))
  const none = counts.get('none') ?? 0
  if (view.field || view.kind === 'aqhi')
    rows.push({ id: 'none', label: view.kind === 'aqhi' ? 'Unavailable' : 'No data', color: '#9b9b9b', count: none })
  return rows
}

export const classMatches = (record: AirRecord, classId: string | null) =>
  !classId || (classId === 'none' ? record.classId == null : record.classId === classId)

export interface Summary {
  total: number
  reporting: number
  aboveObjective: number | null
  stale: number
  highest: AirRecord | null
}

export function summarize(view: AirView, records: AirRecord[]): Summary {
  const reporting = records.filter((r) => r.value != null)
  const objective = view.objective
  const aboveObjective =
    objective && view.field === objective.field ? reporting.filter((r) => r.value! >= objective.value).length : null
  return {
    total: records.length,
    reporting: reporting.length,
    aboveObjective,
    stale: records.filter((r) => r.stale && (view.kind === 'aqhi' || r.value != null)).length,
    highest: [...reporting].sort(byValue)[0] ?? null,
  }
}

/** Every station reading the view could show, pollutants first, for the details panel and CSV. */
export function stationReadings(station: Station) {
  return Object.keys(station.values)
    .filter((field) => station.values[field] != null)
    .sort(byFieldOrder)
    .map((field) => ({
      field,
      label: fieldLabel(field),
      value: station.values[field] as number,
      unit: fieldUnit(field, station.units),
      group: FIELDS[field]?.group ?? 'pollutant',
    }))
}

/** Wide rows for the toolkit's time series, one per hour, `null` where the station published nothing. */
export function historyRows(history: History, fields: string[]): TimelineRow[] {
  return history.records.map((record) => {
    const row: TimelineRow = { x: record.x }
    for (const field of fields) row[field] = record.values[field] ?? null
    return row
  })
}

/** Fields a history panel offers: pollutants, then averages, then weather, without direction lines. */
export const historyFields = (history: History) =>
  history.fields.filter((field) => !isDirection(field) && field !== 'AQHI').sort(byFieldOrder)

export function maxObserved(history: History, field: string): number | null {
  let max: number | null = null
  for (const record of history.records) {
    const value = record.values[field]
    if (value != null && (max == null || value > max)) max = value
  }
  return max
}

const columnsFor = (view: AirView) =>
  view.kind === 'aqhi'
    ? [
        'AQHI area',
        'AQHI ID',
        'Observed',
        'Risk',
        'Today',
        'Tonight',
        'Tomorrow',
        'Tomorrow night',
        'Hour ending (PST)',
      ]
    : [
        'Station',
        'EMS ID',
        'City',
        'Owner',
        'Latitude',
        'Longitude',
        view.field ?? 'Class',
        'Unit',
        'Hour ending (PST)',
      ]

const pstText = (time: number | null) =>
  time == null ? '' : new Date(time - 8 * 3_600_000).toISOString().slice(0, 16).replace('T', ' ')

/** The rows the map and list show, with the source's identity columns and its PST timestamps. */
export function recordsCsv(view: AirView, records: AirRecord[]): string {
  const rows = records.map((r) => {
    if (r.area) {
      const a = r.area
      return [a.name, a.id, a.text, a.risk, ...a.forecasts.map((f) => f.text), pstText(a.observed)]
    }
    const s = r.station!
    return [
      s.name,
      s.id,
      s.city,
      s.owner,
      s.latitude,
      s.longitude,
      view.field ? r.value : r.classLabel,
      view.field ? fieldUnit(view.field, s.units) : '',
      pstText(s.observed),
    ]
  })
  return toCsv(columnsFor(view), rows)
}

/** Camera presets. The northeast frame is the source map's own extent (`init_NE.js`). */
export const REGIONS: { id: string; label: string; bbox: BBox }[] = [
  { id: 'province', label: 'Province', bbox: [-139.1, 48.2, -114, 60] },
  { id: 'lower-mainland', label: 'Lower Mainland', bbox: [-123.45, 48.95, -121.3, 49.55] },
  { id: 'vancouver-island', label: 'Vancouver Island', bbox: [-128.5, 48.3, -123.2, 50.9] },
  { id: 'okanagan', label: 'Okanagan and Kootenay', bbox: [-120.6, 48.95, -114.6, 51.1] },
  { id: 'central', label: 'Central Interior', bbox: [-124.8, 51.6, -121.3, 54.4] },
  { id: 'northwest', label: 'Northwest', bbox: [-130.5, 53.6, -125.9, 55.4] },
  { id: 'northeast', label: 'Northeast', bbox: [-122, 55, -120, 57] },
]
export const regionById = (id: string | null) => REGIONS.find((r) => r.id === id) ?? REGIONS[0]

/** The latest forecast hour at or before `now`; the first hour when the forecast starts later. */
export function startFrame(times: readonly string[], now: number): number {
  let best = 0
  for (let i = 0; i < times.length; i++) if (Date.parse(times[i]) <= now) best = i
  return best
}

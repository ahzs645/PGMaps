import type { SourceRow } from './source'

/**
 * Normalized station, AQHI-area and history records. Blank source cells stay `null`; zero is a reading.
 * Station identity is `EMS_ID`, AQHI areas are their `AQHI-…` history ID: the two are never merged.
 */

export const STATION_COLUMNS = ['EMS_ID', 'STATION_NAME', 'LATITUDE', 'LONGITUDE', 'STATUS', 'DATE_PST'] as const
export const AQHI_COLUMNS = ['AQHI_AREA', 'LATITUDE', 'LONGITUDE', 'VALUE', 'DATE_PST', 'URL'] as const
export const STATION_HISTORY_COLUMNS = ['DATE_PST', 'EMS_ID'] as const
export const AQHI_HISTORY_COLUMNS = ['DATE_PST', 'AQHI_AREA', 'AQHI'] as const

/** Fixed Pacific Standard Time (UTC−8) as the source's `DATE_PST` columns hold it, all year round. */
export function pstTime(text: string | undefined): number | null {
  const match = /^(\d{4})-(\d{2})-(\d{2})[ T](\d{2}):(\d{2})/.exec(text?.trim() ?? '')
  if (!match) return null
  const [, y, mo, d, h, mi] = match.map(Number)
  const time = Date.UTC(y, mo - 1, d, h + 8, mi)
  return Number.isFinite(time) ? time : null
}

export function reading(text: string | undefined): number | null {
  const trimmed = text?.trim() ?? ''
  if (!trimmed) return null
  const value = Number(trimmed)
  return Number.isFinite(value) ? value : null
}

export interface Station {
  id: string
  serial: string
  name: string
  city: string
  network: string
  owner: string
  environment: string
  established: string
  notes: string
  longitude: number
  latitude: number
  height: number | null
  status: string
  /** Each published measurement, `null` when the station has no current value for it. */
  values: Record<string, number | null>
  units: Record<string, string>
  pm25Instrument: string
  /** UTC milliseconds of the readings (the hour ending, from `DATE_PST`). */
  observed: number | null
  observedText: string
  reportUrl: string
  secondReportUrl: string
  detailsUrl: string
}

const MEASURED = [
  'PM25',
  'PM25_24',
  'PM10',
  'PM10_24',
  'O3',
  'O3_8',
  'NO2',
  'NO2_24',
  'NO',
  'NO_24',
  'NOX',
  'NOX_24',
  'SO2',
  'SO2_24',
  'TRS',
  'TRS_24',
  'H2S',
  'H2S_24',
  'CO',
  'WDIR_VEC',
  'WSPD_SCLR',
  'TEMP',
  'HUMIDITY',
  'PRECIPITATION',
  'BAR_PRESSURE',
  'SNOWDEPTH',
] as const

/** Unit columns do not all follow `<field>_UNIT`. Averages share their hourly field's unit. */
const UNIT_COLUMN: Record<string, string> = {
  WDIR_VEC: 'WDIR_UNIT',
  WSPD_SCLR: 'WSPD_UNIT',
  BAR_PRESSURE: 'PRESSURE_UNIT',
}
const unitColumn = (field: string) => UNIT_COLUMN[field] ?? `${field.replace(/_(24|8)$/, '')}_UNIT`

export function toStation(row: SourceRow): Station | null {
  const longitude = reading(row.LONGITUDE)
  const latitude = reading(row.LATITUDE)
  const id = row.EMS_ID?.trim()
  if (!id || longitude == null || latitude == null || Math.abs(latitude) > 90 || Math.abs(longitude) > 180) return null
  const values: Record<string, number | null> = {}
  const units: Record<string, string> = {}
  for (const field of MEASURED) {
    values[field] = reading(row[field])
    const unit = row[unitColumn(field)]?.trim()
    if (unit) units[field] = unit
  }
  return {
    id,
    serial: row.SERIAL_CODE?.trim() ?? '',
    name: row.STATION_NAME?.trim() || id,
    city: row.CITY?.trim() ?? '',
    network: row.CATEGORY?.trim() ?? '',
    owner: row.STATION_OWNER?.trim() ?? '',
    environment: row.STATION_ENVIRONMENT?.trim() ?? '',
    established: row.DATE_ESTABLISHED?.trim() ?? '',
    notes: row.NOTES?.trim() ?? '',
    longitude,
    latitude,
    height: reading(row['HEIGHT(m)']),
    status: row.STATUS?.trim() ?? '',
    values,
    units,
    pm25Instrument: row.PM25_INSTRUMENT?.trim() ?? '',
    observed: pstTime(row.DATE_PST),
    observedText: row.DATE?.trim() ?? '',
    reportUrl: row.URL?.trim() ?? '',
    secondReportUrl: row.URL2?.trim() ?? '',
    detailsUrl: row.URL_Station?.trim() ?? '',
  }
}

export interface Forecast {
  /** The source's period label (Today, Tonight, Tomorrow, Tomorrow Night), read from the row. */
  label: string
  value: number | null
  text: string
  risk: string
}

export interface AqhiArea {
  /** The history ID the source links to (`AQHI-SMITHERS`). */
  id: string
  name: string
  longitude: number
  latitude: number
  value: number | null
  /** The published display value (`2`, `10+`), kept beside the decimal value it rounds. */
  text: string
  risk: string
  observed: number | null
  observedText: string
  forecasts: Forecast[]
  /** The at-risk and general population messages (`AQHICURRENT_Text2`, `_Text3`) and the AQHI+ note, as published. */
  atRisk: string
  general: string
  plus: string
  url: string
}

const FORECASTS = ['FIRST', 'SECOND', 'THIRD', 'FOURTH'] as const
const DEFAULT_LABELS = ['Today', 'Tonight', 'Tomorrow', 'Tomorrow Night']

export function areaId(row: SourceRow): string {
  const fromUrl = /[?&]id=([^&#]+)/.exec(row.URL ?? '')?.[1]
  if (fromUrl) return decodeURIComponent(fromUrl).toUpperCase()
  return `AQHI-${(row.AQHI_AREA ?? '')
    .trim()
    .toUpperCase()
    .replace(/[^A-Z0-9]+/g, '_')}`
}

export function toArea(row: SourceRow): AqhiArea | null {
  const longitude = reading(row.LONGITUDE)
  const latitude = reading(row.LATITUDE)
  const name = row.AQHI_AREA?.trim()
  if (!name || longitude == null || latitude == null) return null
  return {
    id: areaId(row),
    name,
    longitude,
    latitude,
    value: reading(row.VALUE),
    text: row.VALUE_CHAR?.trim() || row.VALUE?.trim() || '',
    risk: row.AQHICURRENT_Text1?.trim() ?? '',
    observed: pstTime(row.DATE_PST),
    observedText: row.DATE?.trim() ?? '',
    forecasts: FORECASTS.map((key, index) => ({
      label: row[`${key}_FORECAST_LABEL`]?.trim() || DEFAULT_LABELS[index],
      value: reading(row[`${key}_FORECAST`]),
      text: row[`${key}_FORECAST_CHAR`]?.trim() || row[`${key}_FORECAST`]?.trim() || '',
      risk: row[`${key}_FORECAST_Text1`]?.trim() ?? '',
    })),
    atRisk: row.AQHICURRENT_Text2?.trim() ?? '',
    general: row.AQHICURRENT_Text3?.trim() ?? '',
    plus: row.AQHIPLUS_Text?.trim() ?? '',
    url: row.URL?.trim() ?? '',
  }
}

export interface HistoryRecord {
  /** UTC milliseconds of the hour ending. */
  x: number
  values: Record<string, number | null>
}

export interface History {
  id: string
  name: string
  /** Fields with at least one value, in source order. */
  fields: string[]
  records: HistoryRecord[]
}

const HISTORY_META = new Set([
  'DATE_PST',
  'DATE_LOCAL',
  'DATE',
  'STATION',
  'STATION_NAME',
  'EMS_ID',
  'AQHI_AREA',
  'LATITUDE',
  'LONGITUDE',
  'AQHI_CHAR',
])

/** Oldest first, one record per hour; a repeated hour keeps the source's first row. */
export function toHistory(id: string, rows: SourceRow[]): History {
  const seen = new Set<number>()
  const records: HistoryRecord[] = []
  const fields: string[] = []
  for (const row of rows) {
    const x = pstTime(row.DATE_PST)
    if (x == null || seen.has(x)) continue
    seen.add(x)
    const values: Record<string, number | null> = {}
    for (const [key, text] of Object.entries(row)) {
      if (HISTORY_META.has(key)) continue
      const value = reading(text)
      values[key] = value
      if (value != null && !fields.includes(key)) fields.push(key)
    }
    records.push({ x, values })
  }
  records.sort((a, b) => a.x - b.x)
  const first = rows[0] ?? {}
  return {
    id,
    name: first.STATION?.trim() || first.STATION_NAME?.trim() || first.AQHI_AREA?.trim() || id,
    fields: rows.length ? Object.keys(first).filter((key) => fields.includes(key)) : [],
    records,
  }
}

/**
 * The air monitors as the Air Quality map, the aq map, the explorer and the score builder show them:
 * the rows' shapes and how they become monitors. Plain and portable: the rows are read by the
 * browser's bindings (`state/web.ts`), which hand them to `state/monitors.ts`.
 */
import { parseCsvRecords } from '@/lib/parseCsv'
import type { AirMonitor } from './types'

export interface RawMonitor {
  id?: string | number
  site_id?: string | number
  siteId?: string | number
  sensor_index?: string | number
  name?: string
  site_name?: string
  monitor?: string
  network?: string
  network_id?: string
  monitor_type?: string
  latitude?: number | string
  longitude?: number | string
  lng?: number | string
  lat?: number | string
  lon?: number | string
  city?: string
  province?: string
  state?: string
  status?: string
  parameters?: string[] | string
  source?: string
  dateObserved?: string
  date_last_obs?: string
  date_last_observed?: string
  date?: string
  pm25Recent?: number | string | null
  pm25_recent?: number | string | null
  pm25_10min?: number | string | null
  pm25_10min_r?: number | string | null
  pm25_recent_r?: number | string | null
  pm25_1hr?: number | string | null
  pm25_1hr_r?: number | string | null
  pm25_3hr?: number | string | null
  pm25_3hr_r?: number | string | null
  pm25_24hr?: number | string | null
  pm25_24hr_r?: number | string | null
  val?: number | string | null
  val_1hr?: number | string | null
  val_24hr?: number | string | null
  temperature?: number | string | null
  rh?: number | string | null
  pressure?: number | string | null
  prov_terr?: string
  metadata?: {
    temperature?: number | string | null
    humidity?: number | string | null
    pressure?: number | string | null
    [key: string]: number | string | null | undefined
  } | null
}

export type SpartanMonitorRow = {
  Site_Code?: string
  City?: string
  Country?: string
  Latitude?: string
  Longitude?: string
  Start_date?: string
  End_date?: string
}

export type BcAirStationRow = {
  SERIAL_CODE?: string
  EMS_ID?: string
  STATION_NAME?: string
  CITY?: string
  LATITUDE?: string
  LONGITUDE?: string
  STATUS?: string
  PM25?: string
  PM25_24?: string
  DATE_PST?: string
  CATEGORY?: string
}

interface GeoJsonMonitorFeature {
  type?: string
  properties?: RawMonitor | null
  geometry?: {
    type?: string
    coordinates?: Array<number | string>
  } | null
}

function hashString(value: string): number {
  let hash = 0
  for (let index = 0; index < value.length; index += 1) {
    hash = (hash << 5) - hash + value.charCodeAt(index)
    hash |= 0
  }
  return Math.abs(hash)
}

function roundOneDecimal(value: number): number {
  return Math.round(value * 10) / 10
}

function buildFakePm25Value(monitor: AirMonitor): number {
  const seed = hashString(`${monitor.network}:${monitor.id}:${monitor.latitude}:${monitor.longitude}`)
  const regionalSignal = (Math.sin((monitor.latitude + 90) * 0.31) + Math.cos((monitor.longitude + 180) * 0.27)) * 6
  const networkOffset =
    monitor.network === 'PA'
      ? 4
      : monitor.network === 'EGG'
        ? 2
        : monitor.network === 'FEM' || monitor.network === 'BC ENV'
          ? -1
          : 1
  const seededSignal = seed % 37
  return roundOneDecimal(Math.max(1.8, Math.min(125, 8 + seededSignal + regionalSignal + networkOffset)))
}

function withFakeAqmapObservations(monitors: AirMonitor[]): AirMonitor[] {
  const now = new Date().toISOString()

  return monitors.map((monitor) => {
    if (
      monitor.pm25Recent !== null ||
      monitor.pm25OneHour !== null ||
      monitor.pm25ThreeHour !== null ||
      monitor.pm25TwentyFourHour !== null
    ) {
      return monitor
    }

    const oneHour = buildFakePm25Value(monitor)
    const tenMinute = roundOneDecimal(Math.max(0.5, oneHour * 1.08))
    const threeHour = roundOneDecimal(Math.max(0.5, oneHour * 0.92))
    const twentyFourHour = roundOneDecimal(Math.max(0.5, oneHour * 0.72))

    return {
      ...monitor,
      dateObserved: monitor.dateObserved || now,
      pm25Recent: tenMinute,
      pm25RecentRaw: tenMinute,
      pm25OneHour: oneHour,
      pm25OneHourRaw: oneHour,
      pm25ThreeHour: threeHour,
      pm25ThreeHourRaw: threeHour,
      pm25TwentyFourHour: twentyFourHour,
      pm25TwentyFourHourRaw: twentyFourHour,
      aqhiValue: monitor.aqhiValue ?? oneHour,
      aqhiOneHourValue: monitor.aqhiOneHourValue ?? oneHour,
      aqhiTwentyFourHourValue: monitor.aqhiTwentyFourHourValue ?? twentyFourHour,
      metadata: {
        ...(monitor.metadata ?? {}),
        simulated: 'true',
      },
    }
  })
}

function normalizeParameters(value: RawMonitor['parameters']): string[] {
  if (Array.isArray(value)) {
    return value.filter(Boolean)
  }
  if (typeof value === 'string') {
    const trimmed = value.trim()
    if (!trimmed) return ['PM2.5']

    try {
      const parsed = JSON.parse(trimmed)
      if (Array.isArray(parsed)) {
        const parsedParams = parsed.map((item) => String(item).trim()).filter(Boolean)
        if (parsedParams.length > 0) return parsedParams
      }
    } catch {
      // Non-JSON string values are handled by delimiter split below.
    }

    const splitParams = trimmed
      .split(/[|,]/)
      .map((item) => item.trim().replace(/^["[\]]+|["[\]]+$/g, ''))
      .filter(Boolean)
    if (splitParams.length > 0) return splitParams
  }
  return ['PM2.5']
}

export function normalizeMonitor(row: RawMonitor): AirMonitor | null {
  const id = String(row.id ?? row.site_id ?? row.siteId ?? row.sensor_index ?? '')
  const name = row.name?.trim() || row.site_name?.trim() || row.monitor?.trim() || id
  const network = normalizeNetworkSlug(
    row.network?.trim() || row.network_id?.trim() || row.monitor_type?.trim() || 'Unknown',
  )

  const latitude = typeof row.latitude === 'number' ? row.latitude : parseFloat(String(row.latitude ?? row.lat ?? ''))

  const longitude =
    typeof row.longitude === 'number' ? row.longitude : parseFloat(String(row.longitude ?? row.lng ?? row.lon ?? ''))

  if (!id || !name || !Number.isFinite(latitude) || !Number.isFinite(longitude)) {
    return null
  }

  return {
    id,
    name,
    network,
    latitude,
    longitude,
    city: row.city || null,
    province: row.province || row.state || row.prov_terr || null,
    status: row.status || null,
    parameters: normalizeParameters(row.parameters),
    source: row.source || null,
    dateObserved: row.dateObserved || row.date_last_obs || row.date_last_observed || row.date || null,
    pm25Recent: normalizeNumericValue(row.pm25Recent ?? row.pm25_10min ?? row.pm25_recent),
    pm25RecentRaw: normalizeNumericValue(row.pm25_10min_r ?? row.pm25_recent_r),
    pm25OneHour: normalizeNumericValue(row.pm25_1hr),
    pm25OneHourRaw: normalizeNumericValue(row.pm25_1hr_r),
    pm25ThreeHour: normalizeNumericValue(row.pm25_3hr),
    pm25ThreeHourRaw: normalizeNumericValue(row.pm25_3hr_r),
    pm25TwentyFourHour: normalizeNumericValue(row.pm25_24hr),
    pm25TwentyFourHourRaw: normalizeNumericValue(row.pm25_24hr_r),
    aqhiValue: normalizeNumericValue(row.val),
    aqhiOneHourValue: normalizeNumericValue(row.val_1hr),
    aqhiTwentyFourHourValue: normalizeNumericValue(row.val_24hr),
    metadata: row.metadata
      ? {
          ...row.metadata,
          temperature: normalizeNumericValue(row.metadata.temperature),
          humidity: normalizeNumericValue(row.metadata.humidity),
          pressure: normalizeNumericValue(row.metadata.pressure),
        }
      : {
          temperature: normalizeNumericValue(row.temperature),
          humidity: normalizeNumericValue(row.rh),
          pressure: normalizeNumericValue(row.pressure),
        },
  }
}

function normalizeNumericValue(value: number | string | null | undefined): number | null {
  if (value === null || value === undefined || value === '') return null
  const numeric = typeof value === 'number' ? value : Number(value)
  return Number.isFinite(numeric) ? numeric : null
}

export function parseCsv(text: string): RawMonitor[] {
  return parseCsvRecords(text) as unknown as RawMonitor[]
}

function normalizeNetworkSlug(slug: string): string {
  const value = slug.toLowerCase()
  if (value.includes('purpleair')) return 'PA'
  if (value.includes('aqegg')) return 'EGG'
  if (value.includes('agency') || value.includes('fem') || value.includes('regulatory')) return 'FEM'
  return slug
}

export function rowsFromJsonPayload(payload: unknown, fallbackNetwork?: string): RawMonitor[] {
  if (Array.isArray(payload)) return payload as RawMonitor[]

  if (
    payload &&
    typeof payload === 'object' &&
    'type' in payload &&
    (payload as { type?: unknown }).type === 'FeatureCollection' &&
    Array.isArray((payload as { features?: unknown }).features)
  ) {
    const featureCollection = payload as unknown as { features: GeoJsonMonitorFeature[] }
    return (featureCollection.features ?? []).map((feature) => {
      const coordinates = feature.geometry?.coordinates ?? []
      const [longitude, latitude] = coordinates
      return {
        ...(feature.properties ?? {}),
        longitude,
        latitude,
        network: feature.properties?.network ?? (fallbackNetwork ? normalizeNetworkSlug(fallbackNetwork) : undefined),
      }
    })
  }

  if (payload && typeof payload === 'object') {
    const maybeData =
      (payload as { data?: unknown; monitors?: unknown; rows?: unknown }).data ??
      (payload as { data?: unknown; monitors?: unknown; rows?: unknown }).monitors ??
      (payload as { data?: unknown; monitors?: unknown; rows?: unknown }).rows
    return rowsFromJsonPayload(maybeData, fallbackNetwork)
  }

  return []
}

export function dedupeRows(rows: RawMonitor[]): RawMonitor[] {
  const seen = new Set<string>()
  return rows.filter((row) => {
    const id = String(row.id ?? row.site_id ?? row.siteId ?? row.sensor_index ?? '')
    const network = row.network ?? row.network_id ?? row.monitor_type ?? 'Unknown'
    const lat = row.latitude ?? row.lat
    const lng = row.longitude ?? row.lng ?? row.lon
    const key = id ? `${network}:${id}` : `${network}:${lat}:${lng}`
    if (seen.has(key)) return false
    seen.add(key)
    return true
  })
}

/** The rows' monitors, sorted by name; the aq map's lack of observations is filled with simulated ones, as before. */
export function monitorsFromRows(rows: readonly RawMonitor[], aqmapCompatible: boolean): AirMonitor[] {
  const normalized = rows.map((row) => normalizeMonitor(row)).filter((row): row is AirMonitor => row !== null)
  const monitorsForView = aqmapCompatible ? withFakeAqmapObservations(normalized) : normalized
  monitorsForView.sort((a, b) => a.name.localeCompare(b.name))
  return monitorsForView
}

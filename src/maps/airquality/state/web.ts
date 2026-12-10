/**
 * The air monitors' web bindings (`docs/state-atoms.md`, **Portable atoms and their bindings**): the
 * browser's reader of the monitor files, given through `ToolState`, and the hook the Air Quality
 * map, the aq map, the explorer and the score builder read the monitors with.
 */
import { useAtomValue } from '@effect/atom-react'
import * as Cause from 'effect/Cause'
import { AsyncResult, Atom } from 'effect/reactivity'
import { withBase } from '@/lib/dataUrl'
import { fetchGzipText, fetchJson } from '@/lib/fetchJson'
import {
  dedupeRows,
  parseCsv,
  rowsFromJsonPayload,
  type BcAirStationRow,
  type RawMonitor,
  type SpartanMonitorRow,
} from '../monitorRows'
import type { AirMonitor } from '../types'
import {
  keptMonitorsAtom,
  monitorReadAtom,
  monitorReaderAtom,
  type MonitorReader,
  type MonitorReadFailure,
} from './monitors'

async function fetchJsonRows(url: string, signal: AbortSignal, fallbackNetwork?: string): Promise<RawMonitor[]> {
  return rowsFromJsonPayload(await fetchJson(url, signal), fallbackNetwork)
}

async function fetchOptionalJsonRows(
  url: string,
  signal: AbortSignal,
  fallbackNetwork?: string,
): Promise<RawMonitor[]> {
  try {
    return await fetchJsonRows(url, signal, fallbackNetwork)
  } catch {
    return []
  }
}

async function fetchOptionalCsvText(url: string, signal: AbortSignal): Promise<string | null> {
  try {
    return await fetchGzipText(url, signal)
  } catch {
    return null
  }
}

async function fetchSpartanRows(signal: AbortSignal): Promise<RawMonitor[]> {
  const text = await fetchOptionalCsvText('/data/spartan.csv', signal)
  if (!text) return []

  return (parseCsv(text) as unknown as SpartanMonitorRow[]).map((row) => ({
    id: row.Site_Code,
    name: row.City && row.Country ? `${row.City}, ${row.Country}` : row.City || row.Site_Code,
    network: 'SPARTAN',
    latitude: row.Latitude,
    longitude: row.Longitude,
    status: row.End_date ? 'inactive' : 'active',
    parameters: ['PM2.5', 'Aerosol'],
    source: 'spartan',
    date: row.End_date || row.Start_date,
  }))
}

async function fetchBcEnvRows(signal: AbortSignal): Promise<RawMonitor[]> {
  const text = await fetchOptionalCsvText('/data/bc/bc_air_monitoring_stations.csv', signal)
  if (!text) return []

  return (parseCsv(text) as unknown as BcAirStationRow[]).map((row) => ({
    id: row.SERIAL_CODE || row.EMS_ID,
    name: row.STATION_NAME,
    network: 'BC ENV',
    latitude: row.LATITUDE,
    longitude: row.LONGITUDE,
    city: row.CITY,
    province: 'BC',
    status: row.STATUS,
    parameters: ['PM2.5', 'O3', 'NO2', 'PM10', 'SO2'],
    source: row.CATEGORY || 'bc-env',
    date: row.DATE_PST,
    pm25Recent: row.PM25,
    pm25TwentyFourHour: row.PM25_24,
  }))
}

async function fetchSupplementalMonitorRows(signal: AbortSignal): Promise<RawMonitor[]> {
  const [spartanRows, ascentRows, bcEnvRows, improveRows, nattsRows, ncoreRows, nearRoadRows, pm25SpeciationRows] =
    await Promise.all([
      fetchSpartanRows(signal),
      fetchOptionalJsonRows('/data/ascent-sites.json', signal, 'ASCENT'),
      fetchBcEnvRows(signal),
      fetchOptionalJsonRows('/data/epa/improve.json', signal, 'EPA IMPROVE'),
      fetchOptionalJsonRows('/data/epa/natts.json', signal, 'EPA NATTS'),
      fetchOptionalJsonRows('/data/epa/ncore.json', signal, 'EPA NCORE'),
      fetchOptionalJsonRows('/data/epa/near_road.json', signal, 'EPA NEAR ROAD'),
      fetchOptionalJsonRows('/data/epa/pm25_speciation.json', signal, 'EPA CSN STN'),
    ])

  return [
    ...spartanRows,
    ...ascentRows,
    ...bcEnvRows,
    ...improveRows,
    ...nattsRows,
    ...ncoreRows,
    ...nearRoadRows,
    ...pm25SpeciationRows,
  ]
}

async function fetchAqmapCompatibleRows(signal: AbortSignal): Promise<RawMonitor[]> {
  const directEndpoints = import.meta.env.DEV
    ? ['/data/recent/all/json', '/data/recent/pm25/json', '/data/monitors/all.json']
    : ['/data/monitors/all.json']

  for (const endpoint of directEndpoints) {
    try {
      const rows = await fetchJsonRows(endpoint, signal)
      if (rows.length > 0) return dedupeRows([...rows, ...(await fetchSupplementalMonitorRows(signal))])
    } catch {
      // Try the next aqmap-compatible shape before falling back to static CSV.
    }
  }

  const networkEndpoints: Array<[string, string]> = [
    ['/data/recent/agency/geojson', 'agency'],
    ['/data/recent/purpleair/geojson', 'purpleair'],
    ['/data/recent/aqegg/geojson', 'aqegg'],
  ]
  const networkRows = await Promise.allSettled(
    networkEndpoints.map(([endpoint, network]) => fetchJsonRows(endpoint, signal, network)),
  )
  const combined = networkRows.flatMap((result) => (result.status === 'fulfilled' ? result.value : []))
  if (combined.length > 0) return dedupeRows([...combined, ...(await fetchSupplementalMonitorRows(signal))])

  const csvResponse = await fetch(withBase('/data/monitors.csv'), { signal })
  if (!csvResponse.ok) throw new Error(`Failed to load monitors: ${csvResponse.status}`)
  return dedupeRows([...parseCsv(await csvResponse.text()), ...(await fetchSupplementalMonitorRows(signal))])
}

async function fetchStaticMonitorRows(signal: AbortSignal): Promise<RawMonitor[]> {
  try {
    const response = await fetch(withBase('/data/monitors.csv'), { signal })
    if (!response.ok) {
      throw new Error(`Failed to load monitors: ${response.status}`)
    }
    return dedupeRows([...parseCsv(await response.text()), ...(await fetchSupplementalMonitorRows(signal))])
  } catch (err) {
    if ((err as Error).name === 'AbortError') throw err
    const response = await fetch(withBase('/data/monitors/all.json'), { signal })
    if (!response.ok) throw err
    const json = await response.json()
    if (!Array.isArray(json)) throw err
    return dedupeRows([...(json as RawMonitor[]), ...(await fetchSupplementalMonitorRows(signal))])
  }
}

const browserReader: MonitorReader = {
  rows: (aqmapCompatible, signal) =>
    aqmapCompatible ? fetchAqmapCompatibleRows(signal) : fetchStaticMonitorRows(signal),
}

/** The browser's monitor reader, as `ToolState`'s initial values. */
export const monitorBindings = [[monitorReaderAtom, browserReader]] as const

interface UseAirQualityDataOptions {
  enabled?: boolean
  aqmapCompatible?: boolean
}

const notAskedAtom: Atom.Atom<AsyncResult.AsyncResult<AirMonitor[], MonitorReadFailure>> = Atom.make(
  AsyncResult.initial<AirMonitor[], MonitorReadFailure>(),
).pipe(Atom.withLabel('airquality:monitors-not-asked'))

const failureMessage = (cause: Cause.Cause<unknown>): string => {
  const error = Cause.squash(cause)
  return error instanceof Error ? error.message : String(error)
}

/**
 * The monitors, whether they are being read and why they could not be. While `enabled` is false
 * nothing is read and the last monitors read stay, as before.
 */
export function useAirQualityData(options: boolean | UseAirQualityDataOptions = true) {
  const enabled = typeof options === 'boolean' ? options : (options.enabled ?? true)
  const aqmapCompatible = typeof options === 'object' ? (options.aqmapCompatible ?? false) : false
  const result = useAtomValue(enabled ? monitorReadAtom(aqmapCompatible) : notAskedAtom)
  const kept = useAtomValue(keptMonitorsAtom(aqmapCompatible))
  return {
    monitors: AsyncResult.isSuccess(result) ? result.value : kept,
    loading: enabled && (AsyncResult.isInitial(result) || result.waiting),
    error: enabled && AsyncResult.isFailure(result) ? failureMessage(result.cause) : null,
  }
}

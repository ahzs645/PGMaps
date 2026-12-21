/**
 * The air monitors' web bindings (`docs/state-atoms.md`, **Portable atoms and their bindings**): the
 * browser's reader of the monitor files, given through `ToolState`, and the hook the Air Quality
 * map, the aq map, the explorer and the score builder read the monitors with.
 */
import { useAtomValue } from '@effect/atom-react'
import { AsyncResult } from 'effect/reactivity'
import { notAsked } from '@/lib/state/reads'
import { causeMessage } from '@/lib/state/results'
import { withBase } from '@/lib/dataUrl'
import { fetchGzipText, fetchJson } from '@/lib/fetchJson'
import { dedupeRows, parseCsv, rowsFromJsonPayload, type RawMonitor } from '../monitorRows'
import { staticMonitorRows, supplementalMonitorRows } from '../staticMonitors'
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

function monitorSources(signal: AbortSignal) {
  return { csv: (path: string) => fetchGzipText(path, signal), json: (path: string) => fetchJson(path, signal) }
}

async function fetchAqmapCompatibleRows(signal: AbortSignal): Promise<RawMonitor[]> {
  const directEndpoints = import.meta.env.DEV
    ? ['/data/recent/all/json', '/data/recent/pm25/json', '/data/monitors/all.json']
    : ['/data/monitors/all.json']

  for (const endpoint of directEndpoints) {
    try {
      const rows = await fetchJsonRows(endpoint, signal)
      if (rows.length > 0) return dedupeRows([...rows, ...(await supplementalMonitorRows(monitorSources(signal)))])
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
  if (combined.length > 0) return dedupeRows([...combined, ...(await supplementalMonitorRows(monitorSources(signal)))])

  const csvResponse = await fetch(withBase('/data/monitors.csv'), { signal })
  if (!csvResponse.ok) throw new Error(`Failed to load monitors: ${csvResponse.status}`)
  return dedupeRows([...parseCsv(await csvResponse.text()), ...(await supplementalMonitorRows(monitorSources(signal)))])
}

const browserReader: MonitorReader = {
  rows: (aqmapCompatible, signal) =>
    aqmapCompatible ? fetchAqmapCompatibleRows(signal) : staticMonitorRows(monitorSources(signal)),
}

/** The browser's monitor reader, as `ToolState`'s initial values. */
export const monitorBindings = [[monitorReaderAtom, browserReader]] as const

interface UseAirQualityDataOptions {
  enabled?: boolean
  aqmapCompatible?: boolean
}

const notAskedAtom = notAsked<AirMonitor[], MonitorReadFailure>('airquality:monitors-not-asked')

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
    error: enabled && AsyncResult.isFailure(result) ? causeMessage(result.cause) : null,
  }
}

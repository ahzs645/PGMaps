/**
 * What the weather page reads from the network, as hooks: each layer's times from GeoMet, ECCC's
 * alerts, and colour tables from wxtools.org or a file. Each read is aborted when superseded, and
 * the last good answer stays on show while the next is read, so nothing blanks on a refresh.
 */
import { useEffect, useState } from 'react'
import { ALERTS_REFRESH_MS, alertsUrl, readAlerts } from '@/lib/weather/alerts'
import { parseColourTable, type ColourTable } from '@/lib/weather/colourTable'
import { capabilitiesUrl, GEOMET_LAYERS, parseTimeDimension, type GeometLayerKey } from '@/lib/weather/geomet'
import { MAX_TABLE_BYTES, wxtoolsUrl, type WxtoolsTable } from '@/lib/weather/wxtoolsTables'

/** GeoMet adds a radar frame every 6 minutes; read the list again a little more often than that. */
export const TIMES_REFRESH_MS = 3 * 60_000
/** A failed read of a layer's times is tried again this many times, this far apart, before it is reported. */
export const TIMES_RETRIES = 3
export const TIMES_RETRY_MS = 5_000

const message = (error: unknown, fallback: string) =>
  error instanceof Error && error.message ? error.message : fallback

export interface LayerTimes {
  times: string[]
  error: string | null
  loading: boolean
}

const NO_TIMES: LayerTimes = { times: [], error: null, loading: false }

/** The times of each layer asked for, read again every `TIMES_REFRESH_MS`. */
export function useGeometTimes(keys: readonly GeometLayerKey[]): Partial<Record<GeometLayerKey, LayerTimes>> {
  const [state, setState] = useState<Partial<Record<GeometLayerKey, LayerTimes>>>({})
  const wanted = [...new Set(keys)].sort().join(',')

  useEffect(() => {
    if (!wanted) return
    const controller = new AbortController()
    const list = wanted.split(',') as GeometLayerKey[]
    const retries = new Set<ReturnType<typeof setTimeout>>()
    const readLayer = (key: GeometLayerKey, attempt: number) => {
      setState((current) => ({ ...current, [key]: { ...(current[key] ?? NO_TIMES), loading: true } }))
      const name = GEOMET_LAYERS[key].name
      fetch(capabilitiesUrl(name), { signal: controller.signal })
        .then(async (response) => {
          if (!response.ok) throw new Error(`GeoMet answered ${response.status}.`)
          const dimension = parseTimeDimension(await response.text(), name)
          if (!dimension?.times.length) throw new Error(`GeoMet lists no times for ${name}.`)
          setState((current) => ({ ...current, [key]: { times: dimension.times, error: null, loading: false } }))
        })
        .catch((error: unknown) => {
          if (controller.signal.aborted) return
          // GeoMet sometimes fails one request (without CORS headers, so the browser reports a network error).
          if (attempt < TIMES_RETRIES) {
            const retry = setTimeout(() => {
              retries.delete(retry)
              readLayer(key, attempt + 1)
            }, TIMES_RETRY_MS)
            retries.add(retry)
            return
          }
          const text = message(error, 'GeoMet could not be reached.')
          // The last list stays: an old frame is better than none.
          setState((current) => ({
            ...current,
            [key]: { ...(current[key] ?? NO_TIMES), error: text, loading: false },
          }))
        })
    }
    const read = () => {
      for (const key of list) readLayer(key, 0)
    }
    read()
    const timer = setInterval(read, TIMES_REFRESH_MS)
    return () => {
      controller.abort()
      clearInterval(timer)
      for (const retry of retries) clearTimeout(retry)
    }
  }, [wanted])

  return state
}

export type AlertCollection = ReturnType<typeof readAlerts>

export interface AlertsState {
  data: AlertCollection | null
  error: string | null
  loading: boolean
  readAt: Date | null
}

/** ECCC's alerts in the West while `enabled`, read again every `ALERTS_REFRESH_MS`. */
export function useWeatherAlerts(enabled: boolean): AlertsState {
  const [state, setState] = useState<AlertsState>({ data: null, error: null, loading: false, readAt: null })

  useEffect(() => {
    if (!enabled) return
    const controller = new AbortController()
    const read = () => {
      setState((current) => ({ ...current, loading: true }))
      fetch(alertsUrl(), { signal: controller.signal })
        .then(async (response) => {
          if (!response.ok) throw new Error(`ECCC's alerts service answered ${response.status}.`)
          const data = readAlerts(await response.json())
          setState({ data, error: null, loading: false, readAt: new Date() })
        })
        .catch((error: unknown) => {
          if (controller.signal.aborted) return
          const text = message(error, 'ECCC’s alerts could not be read.')
          setState((current) => ({ ...current, error: text, loading: false }))
        })
    }
    read()
    const timer = setInterval(read, ALERTS_REFRESH_MS)
    return () => {
      controller.abort()
      clearInterval(timer)
    }
  }, [enabled])

  return state
}

/** A table read from wxtools.org, once per page visit. */
const wxtoolsRead = new Map<string, Promise<ColourTable>>()

export function readWxtoolsTable(table: WxtoolsTable): Promise<ColourTable> {
  let read = wxtoolsRead.get(table.id)
  if (!read) {
    read = fetch(wxtoolsUrl(table.file))
      .then(async (response) => {
        if (!response.ok) throw new Error(`wxtools.org answered ${response.status} for ${table.name}.`)
        const text = await response.text()
        if (text.length > MAX_TABLE_BYTES) throw new Error(`${table.name} is larger than a colour table.`)
        return parseColourTable(text)
      })
      .catch((error: unknown) => {
        wxtoolsRead.delete(table.id) // A failed read is tried again next time.
        throw error
      })
    wxtoolsRead.set(table.id, read)
  }
  return read
}

export async function readTableFile(file: File): Promise<ColourTable> {
  if (file.size > MAX_TABLE_BYTES) throw new Error(`${file.name} is larger than a colour table (64 KB).`)
  return parseColourTable(await file.text())
}

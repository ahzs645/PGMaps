/**
 * What the weather page's Forecast group reads, as hooks in the page's own pattern (`weatherData.ts`): a forecast
 * layer's valid times and run from GeoMet, and a point's hourly forecast from Open-Meteo. Each read is aborted when
 * superseded, and the last good answer stays on show while the next is read, so neither the map nor the chart
 * blanks on a refresh or a change of model.
 */
import { useEffect, useState } from 'react'
import { capabilitiesUrl } from '@/lib/weather/geomet'
import { parseForecastTimes, type ForecastTimes } from '@/lib/weather/forecastLayers'
import {
  pointForecastUrl,
  readPointForecast,
  type PointForecast,
  type PointModelKey,
} from '@/lib/weather/pointForecast'
import { TIMES_RETRIES, TIMES_RETRY_MS } from './weatherData'

/** A new run lands every 6 h (12 h for the GDPS); read the list again well within that. */
export const FORECAST_TIMES_REFRESH_MS = 20 * 60_000

const message = (error: unknown, fallback: string) =>
  error instanceof Error && error.message ? error.message : fallback

export interface ForecastTimesState extends ForecastTimes {
  /** The GeoMet layer the times are of: until the next read lands they may be another layer's. */
  layer: string | null
  loading: boolean
  error: string | null
}

const NO_TIMES: ForecastTimesState = { layer: null, times: [], run: null, loading: false, error: null }

/** A GeoMet layer's valid times and latest run while `layer` is set, read again every `FORECAST_TIMES_REFRESH_MS`. */
export function useForecastTimes(layer: string | null): ForecastTimesState {
  const [state, setState] = useState<ForecastTimesState>(NO_TIMES)
  useEffect(() => {
    if (!layer) return
    const controller = new AbortController()
    let retry: ReturnType<typeof setTimeout> | undefined
    const read = (attempt: number) => {
      setState((current) => ({ ...current, loading: true }))
      fetch(capabilitiesUrl(layer), { signal: controller.signal })
        .then(async (response) => {
          if (!response.ok) throw new Error(`GeoMet answered ${response.status}.`)
          const times = parseForecastTimes(await response.text(), layer)
          if (!times?.times.length) throw new Error(`GeoMet lists no times for ${layer}.`)
          setState({ layer, ...times, loading: false, error: null })
        })
        .catch((error: unknown) => {
          if (controller.signal.aborted) return
          // GeoMet sometimes fails one request without CORS headers; try again before saying so.
          if (attempt < TIMES_RETRIES) {
            retry = setTimeout(() => read(attempt + 1), TIMES_RETRY_MS)
            return
          }
          // The last list stays: the map keeps the hour it shows.
          setState((current) => ({
            ...current,
            loading: false,
            error: message(error, 'GeoMet could not be reached.'),
          }))
        })
    }
    read(0)
    const timer = setInterval(() => read(0), FORECAST_TIMES_REFRESH_MS)
    return () => {
      controller.abort()
      clearInterval(timer)
      clearTimeout(retry)
    }
  }, [layer])
  return state
}

export interface PointForecastState {
  /** The last forecast read; it stays on show while the next point's or model's is read. */
  data: PointForecast | null
  loading: boolean
  error: string | null
}

/** A map point's hourly forecast from one Open-Meteo model, while a point is chosen. */
export function usePointForecast(point: readonly [number, number] | null, model: PointModelKey): PointForecastState {
  const url = point ? pointForecastUrl(point, model) : null
  // Each answer names the request it is for, so "loading" is derived: asked for, and not yet answered.
  const [answer, setAnswer] = useState<{ url: string; data: PointForecast | null; error: string | null } | null>(null)
  const [data, setData] = useState<PointForecast | null>(null)
  useEffect(() => {
    if (!url) return
    const controller = new AbortController()
    fetch(url, { signal: controller.signal })
      .then(async (response) => {
        const body: unknown = await response.json().catch(() => null)
        if (!response.ok && !body) throw new Error(`Open-Meteo answered ${response.status}.`)
        const read = readPointForecast(body, model)
        setData(read)
        setAnswer({ url, data: read, error: null })
      })
      .catch((error: unknown) => {
        if (controller.signal.aborted) return
        setAnswer({ url, data: null, error: message(error, 'Open-Meteo could not be reached.') })
      })
    return () => controller.abort()
  }, [url, model])
  const answered = answer?.url === url
  return {
    data: url ? data : null,
    loading: !!url && !answered,
    error: answered ? (answer?.error ?? null) : null,
  }
}

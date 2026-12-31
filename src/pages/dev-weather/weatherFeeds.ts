/**
 * The weather page's other live reads: NOAA's mosaic times, ECCC's surface observations and city
 * forecasts. Each reads only while its layer is on, again on a timer, aborts on cleanup, and keeps
 * its last good answer through a failed read.
 */
import { useEffect, useRef, useState } from 'react'
import { parseTimeDimension } from '@pgmaps/geo-toolkit/map/wms-time'
import {
  cityForecastsUrl,
  FORECASTS_REFRESH_MS,
  readCityForecasts,
  type CityForecast,
} from '@/lib/weather/cityForecasts'
import { MOSAICS, mosaicCapabilitiesUrl } from '@/lib/weather/nexrad'
import {
  OBSERVATIONS_REFRESH_MS,
  observationHour,
  observationsUrl,
  readObservations,
  type Observation,
} from '@/lib/weather/observations'

/** The West the page reads stations and forecasts for: BC, Yukon, Alberta and the border. */
export const FEED_BBOX = [-141, 48, -110, 60.1] as const

export interface FeedState<T> {
  data: T | null
  error: string | null
  loading: boolean
  readAt: Date | null
}

/** A failed read is tried again after this long, rather than at the next refresh. */
const RETRY_MS = 30_000

/** A failed read in words: the HTTP status where there was one; a network or CORS failure says only that it failed. */
const message = (error: unknown, fallback: string) =>
  error instanceof Error && error.message.startsWith(fallback) ? error.message : `${fallback}.`

/**
 * Reads `url()` while `enabled`, every `refreshMs`, through `read`. `url` is called at each read,
 * so a feed whose address moves with the clock (an observation hour) follows it.
 */
function useFeed<T>(
  enabled: boolean,
  url: () => string,
  read: (answer: unknown, text: string) => T,
  refreshMs: number,
  failure: string,
): FeedState<T> {
  const [state, setState] = useState<FeedState<T>>({ data: null, error: null, loading: false, readAt: null })
  const urlRef = useRef(url)
  const readRef = useRef(read)
  useEffect(() => {
    urlRef.current = url
    readRef.current = read
  })

  useEffect(() => {
    if (!enabled) return
    const controller = new AbortController()
    let retry: ReturnType<typeof setTimeout> | null = null
    const load = () => {
      if (retry) clearTimeout(retry)
      retry = null
      setState((current) => ({ ...current, loading: true }))
      fetch(urlRef.current(), { signal: controller.signal })
        .then(async (response) => {
          if (!response.ok) throw new Error(`${failure} (HTTP ${response.status}).`)
          const text = await response.text()
          const json = text.trimStart().startsWith('{') ? (JSON.parse(text) as unknown) : null
          setState({ data: readRef.current(json, text), error: null, loading: false, readAt: new Date() })
        })
        .catch((error: unknown) => {
          if (controller.signal.aborted) return
          setState((current) => ({
            ...current,
            error: `${message(error, failure)} Trying again in 30 s.`,
            loading: false,
          }))
          // ECCC's services fail now and then with an answer a page cannot read: try again soon.
          retry = setTimeout(load, RETRY_MS)
        })
    }
    load()
    const timer = setInterval(load, refreshMs)
    return () => {
      controller.abort()
      clearInterval(timer)
      if (retry) clearTimeout(retry)
    }
  }, [enabled, refreshMs, failure])

  return state
}

/** The NOAA mosaic's times (the lower 48's list; the server takes the nearest it has for Alaska). */
export function useMosaicTimes(enabled: boolean): FeedState<string[]> {
  const { workspace, layer } = MOSAICS[0]
  return useFeed(
    enabled,
    () => mosaicCapabilitiesUrl(workspace),
    (_json, text) => parseTimeDimension(text, layer)?.times ?? [],
    3 * 60_000,
    'NOAA’s radar mosaic could not be read',
  )
}

export function useObservations(enabled: boolean): FeedState<{ hour: string; stations: Observation[] }> {
  const hourRef = useRef('')
  return useFeed(
    enabled,
    () => {
      hourRef.current = observationHour()
      return observationsUrl(FEED_BBOX, hourRef.current)
    },
    (json) => ({ hour: hourRef.current, stations: readObservations(json as Parameters<typeof readObservations>[0]) }),
    OBSERVATIONS_REFRESH_MS,
    'ECCC’s observations could not be read',
  )
}

export function useCityForecasts(enabled: boolean): FeedState<CityForecast[]> {
  return useFeed(
    enabled,
    () => cityForecastsUrl(FEED_BBOX),
    (json) => readCityForecasts(json as Parameters<typeof readCityForecasts>[0]),
    FORECASTS_REFRESH_MS,
    'ECCC’s city forecasts could not be read',
  )
}

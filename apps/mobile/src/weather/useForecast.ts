/**
 * The forecast's session choice and the valid times of the field and model on show, as hooks. Times are read from
 * GeoMet's one-layer GetCapabilities and kept for `TIMES_REFRESH_MS`, shared by every hook asking for the same
 * layer (the Layers sheet and the map's raster ask together), and read again after that while the forecast is
 * on. The last list read stays while the next is read or when a read fails, so the map never loses its time.
 */
import { useEffect, useRef, useState, useSyncExternalStore } from 'react'
import { parseForecastTimes, type ForecastSource, type ForecastTimes } from '@/lib/weather/forecastLayers'
import { capabilitiesUrl } from '@/lib/weather/geomet'
import {
  createForecastStore,
  storedChanged,
  storedForecast,
  withStoredForecast,
  type StoredForecast,
} from './forecastChoice'

/** GeoMet adds a run every 6 h (12 h for the GDPS); read the times again a few times between. */
export const TIMES_REFRESH_MS = 30 * 60_000
/** A read that has not answered by then is given up. */
const TIMES_TIMEOUT_MS = 15_000

export const forecastStore = createForecastStore()

/** A slider sends many changes: the kept choice is written this long after the last. */
const SAVE_DELAY_MS = 800

/**
 * Keeps the forecast's field, model and opacities in the app's state document: `stored` is applied once when the
 * document has loaded (`loaded`), and each later change is passed to `save`, after a short pause.
 */
export function usePersistedForecast(
  loaded: boolean,
  stored: StoredForecast | undefined,
  save: (forecast: StoredForecast) => void,
) {
  const latest = useRef({ save, stored })
  const applied = useRef(false)
  useEffect(() => {
    latest.current = { save, stored }
  })
  useEffect(() => {
    if (!loaded) return
    if (!applied.current) {
      applied.current = true
      forecastStore.set((choice) => withStoredForecast(choice, latest.current.stored))
    }
    let last = forecastStore.get()
    let timer: ReturnType<typeof setTimeout> | undefined
    const stop = forecastStore.subscribe(() => {
      const next = forecastStore.get()
      if (!storedChanged(last, next)) return
      last = next
      clearTimeout(timer)
      timer = setTimeout(() => latest.current.save(storedForecast(forecastStore.get())), SAVE_DELAY_MS)
    })
    return () => {
      clearTimeout(timer)
      stop()
    }
  }, [loaded])
}

export function useForecastChoice() {
  return useSyncExternalStore(forecastStore.subscribe, forecastStore.get, forecastStore.get)
}

/**
 * The present, read again every minute while `running`: the hour the forecast follows. Read once in a state
 * initializer, never during render, so a render is pure.
 */
export function useMinuteClock(running: boolean): number {
  const [now, setNow] = useState(() => Date.now())
  useEffect(() => {
    if (!running) return
    const tick = () => setNow(Date.now())
    const first = setTimeout(tick, 0)
    const timer = setInterval(tick, 60_000)
    return () => {
      clearTimeout(first)
      clearInterval(timer)
    }
  }, [running])
  return now
}

export interface ForecastTimesState extends ForecastTimes {
  /** The GeoMet layer the times are of: they belong to another layer until the next read lands. */
  layer: string | null
  loading: boolean
  error: string | null
}

const NONE: ForecastTimesState = { layer: null, times: [], run: null, loading: false, error: null }

/** Each layer's last list and when it was read, and the read in flight, shared by every hook. */
const read = new Map<string, { at: number; times: ForecastTimes }>()
type Read = { promise: Promise<ForecastTimes>; controller: AbortController; readers: number }
const reading = new Map<string, Read>()

/** The controls and map can share a request. Release it as soon as both leave
 * the online map, even if the underlying map is still mounted. */
export function readTimes(layer: string, signal: AbortSignal): Promise<ForecastTimes> {
  if (signal.aborted) return Promise.reject(signal.reason)
  const kept = read.get(layer)
  if (kept && Date.now() - kept.at < TIMES_REFRESH_MS) return Promise.resolve(kept.times)
  let pending = reading.get(layer)
  if (!pending) {
    const controller = new AbortController()
    const timer = setTimeout(() => controller.abort(), TIMES_TIMEOUT_MS)
    const promise = fetch(capabilitiesUrl(layer), { signal: controller.signal })
      .then(async (response) => {
        if (!response.ok) throw Error('GeoMet answered ' + response.status + '.')
        const times = parseForecastTimes(await response.text(), layer)
        if (controller.signal.aborted) throw controller.signal.reason
        if (!times?.times.length) throw Error('GeoMet lists no forecast times for this layer.')
        read.set(layer, { at: Date.now(), times })
        return times
      })
      .catch((error: unknown) => {
        throw controller.signal.aborted
          ? Error('GeoMet took too long to answer.')
          : error instanceof Error
            ? error
            : Error('GeoMet could not be reached.')
      })
      .finally(() => {
        clearTimeout(timer)
        if (reading.get(layer)?.controller === controller) reading.delete(layer)
      })
    pending = { promise, controller, readers: 0 }
    reading.set(layer, pending)
  }
  const current = pending
  current.readers++
  const release = () => {
    if (--current.readers || reading.get(layer) !== current) return
    reading.delete(layer)
    current.controller.abort()
  }
  signal.addEventListener('abort', release, { once: true })
  return current.promise.finally(() => signal.removeEventListener('abort', release))
}

export function useForecastTimes(source: ForecastSource | null, enabled: boolean): ForecastTimesState {
  const layer = enabled && source ? source.layer : null
  const [state, setState] = useState<ForecastTimesState>(() => {
    const kept = layer ? read.get(layer) : undefined
    return kept && layer ? { layer, ...kept.times, loading: false, error: null } : NONE
  })
  useEffect(() => {
    if (!layer) return
    const controller = new AbortController()
    const load = () => {
      setState((last) => ({ ...last, loading: true }))
      readTimes(layer, controller.signal)
        .then((times) => {
          if (!controller.signal.aborted) setState({ layer, ...times, loading: false, error: null })
        })
        .catch((error: Error) => {
          // The last list stays: the map keeps the time it shows.
          if (!controller.signal.aborted) setState((last) => ({ ...last, loading: false, error: error.message }))
        })
    }
    load()
    const refresh = setInterval(load, TIMES_REFRESH_MS)
    return () => {
      controller.abort()
      clearInterval(refresh)
    }
  }, [layer])
  return state
}

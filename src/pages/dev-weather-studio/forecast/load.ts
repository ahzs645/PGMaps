import type { ForecastHorizon } from './horizons'
import { forecastGrids } from './cache'
import { loadNative } from './native'
import { parseLive } from './live'
import { loadReplay } from './replay'
import { FORECAST_HOURS, forecastRequest } from './request'
import type { ForecastBounds, ForecastModel, ForecastRun, NativeField, WindLevel } from './types'

// Bounded per-studio cache. Never reuse a forecast across its UTC hour boundary.
// No automatic retries: the non-commercial Open-Meteo tier counts each
// location and each group of ten variables towards its request allowance.
export async function loadForecast(
  model: ForecastModel,
  bounds: ForecastBounds,
  signal?: AbortSignal,
  force = false,
  level: WindLevel = 'surface',
  field?: NativeField,
  horizon?: ForecastHorizon,
): Promise<ForecastRun> {
  const grids = forecastGrids()
  // A synchronously superseded request (including a StrictMode remount) costs nothing.
  await Promise.resolve()
  signal?.throwIfAborted()
  if (model === 'gfs_native') return loadNative(bounds, level, signal, force, field)
  if (model === 'hrdps_native') {
    const { loadHrdps } = await import('./hrdps')
    return loadHrdps(bounds, signal, force)
  }
  if (model === 'hrdps_replay') {
    if (!grids.interior || force) {
      const { loadInterior } = await import('./interior')
      grids.interior = await loadInterior(signal)
    }
    return grids.interior
  }
  if (model === 'replay') {
    if (!grids.replay || force) grids.replay = await loadReplay(signal)
    return grids.replay
  }

  const request = forecastRequest(model, bounds, horizon)
  const cache = grids.live
  const cached = cache.get(request.url)
  if (!force && cached && cached.expires > Date.now()) return cached.run
  cache.delete(request.url)

  const controller = new AbortController()
  const abort = () => controller.abort()
  signal?.addEventListener('abort', abort, { once: true })
  // Large GEM requests can spend more than 25 seconds streaming the body
  // after the response headers arrive. Model changes still abort immediately.
  const deadline = setTimeout(abort, request.hours > FORECAST_HOURS ? 90_000 : 60_000)
  try {
    const response = await fetch(request.url, { signal: controller.signal, cache: 'no-store' })
    if (response.status === 429)
      throw new Error('Open-Meteo is rate-limiting requests. Retry later or choose the replay.')
    if (!response.ok) throw new Error(`Open-Meteo could not forecast this area (HTTP ${response.status}).`)
    const body: unknown = await response.json()
    signal?.throwIfAborted()
    const run = parseLive(body, request)
    // Check the requested current hour. Even a day-old response could have
    // future frames left while opening on yesterday's weather.
    const current = run.times[run.currentIndex ?? 0]
    const now = Date.now()
    if (current > now || now - current > 2 * 3_600_000 || run.times[run.times.length - 1] < now - 3_600_000) {
      throw new Error('Open-Meteo returned an expired or misdated forecast. Reload or try another model.')
    }
    const expires = Math.min(now + 600_000, current + 3_600_000)
    if (cache.size >= 6) cache.delete(cache.keys().next().value!)
    cache.set(request.url, { run, expires })
    return run
  } catch (error) {
    signal?.throwIfAborted()
    if (controller.signal.aborted) throw new Error('Open-Meteo took too long to reply. Try again later.')
    if (error instanceof TypeError)
      throw new Error('Open-Meteo is unreachable. Check the connection or choose the replay.')
    throw error
  } finally {
    clearTimeout(deadline)
    signal?.removeEventListener('abort', abort)
  }
}

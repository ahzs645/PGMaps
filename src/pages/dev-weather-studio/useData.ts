import { useEffect, useRef, useState, useMemo } from 'react'
import {
  loadBcReplay,
  loadForecast,
  type NativeField,
  type WindLevel,
  type ForecastBounds,
  type ForecastModel,
  type ForecastHorizon,
  type ForecastRun,
} from './forecast'
import { retainForecastGrids } from './forecast/cache'
import { loadMiltonWind, type MiltonWindRun } from './forecast/milton'
import { loadCloudReplaySeries } from './imagery/cloudReplay'
import type { SatelliteGrid } from './imagery/satellite'
import { loadRadarFrames, type RadarSelection, type RadarVolume } from './radar-volume'

export type ForecastRequest = {
  model: ForecastModel
  bounds: ForecastBounds
  force?: boolean
  bcReplay?: boolean
  /** Explicit map extension, never reissued when restoring a saved view. */
  horizon?: ForecastHorizon
  /** Set only by the HRDPS download button. Never restored from a saved scene. */
  downloadGrid?: boolean
}

type Result<T, R> = { request: R; data: T | null; error?: string }

// Always bind results to the full request. Switching region or model invalidates
// the old grid immediately, even before the next useEffect has run.
export function useForecast(input: ForecastRequest, enabled: boolean, level: WindLevel, field: string) {
  useEffect(retainForecastGrids, [])
  const height = input.model === 'gfs_native' ? level : undefined
  const extra: NativeField | undefined =
    input.model === 'gfs_native' && (field === 'temperature' || field === 'humidity') ? field : undefined
  // Keep a completed multi-megabyte request through a visit to the city view.
  // Only GFS makes a new request when the field or pressure level changes.
  const request = useMemo(
    () => (input.model === 'gfs_native' ? { ...input, height, extra } : input),
    [input, height, extra],
  )
  const shouldLoad = input.model === 'hrdps_native' ? !!input.downloadGrid : enabled
  const [result, setResult] = useState<Result<ForecastRun, typeof request>>()
  const lastSuccess = useRef<ForecastRequest | null>(null)
  const current = result?.request === request ? result : undefined
  useEffect(() => {
    if (!shouldLoad || current) return
    const controller = new AbortController()
    const { signal } = controller
    const data = request.bcReplay
      ? loadBcReplay(signal)
      : loadForecast(
          request.model,
          request.bounds,
          signal,
          request.force && lastSuccess.current !== input,
          height,
          extra,
          input.horizon,
        )
    data.then(
      (data) => {
        if (!signal.aborted) {
          lastSuccess.current = input
          setResult({ request, data })
        }
      },
      (error: unknown) => {
        if (!signal.aborted)
          setResult({
            request,
            data: null,
            error: error instanceof Error ? error.message : 'Unable to load the forecast.',
          })
      },
    )
    return () => controller.abort()
  }, [request, shouldLoad, current, input, height, extra])
  return { run: current?.data ?? null, loading: shouldLoad && !current, error: current?.error }
}

/** The Milton forecast has its own domain and irregular valid times. Never
 * show the Pacific forecast as a substitute or seek to a neighbouring frame. */
export function useMiltonWind(enabled: boolean, time: number | null) {
  const request = useMemo(() => ({ enabled }), [enabled])
  const [run, setRun] = useState<MiltonWindRun | null>(null)
  const [failure, setFailure] = useState<typeof request>()
  useEffect(() => {
    if (!request.enabled || run) return
    const controller = new AbortController()
    const { signal } = controller
    loadMiltonWind(signal).then(
      (data) => {
        if (!signal.aborted) setRun(data)
      },
      () => {
        if (!signal.aborted) setFailure(request)
      },
    )
    return () => controller.abort()
  }, [request, run])
  const frame = useMemo(() => (enabled && run ? run.frame(time) : null), [enabled, run, time])
  return {
    enabled,
    frame,
    loading: enabled && !run && failure !== request,
    error: enabled && (failure === request || (!!run && !frame)),
  }
}

export function useCloudArchive(startTime: number | null, index: number, refreshKey: number) {
  const request = useMemo(() => ({ startTime, refreshKey }), [startTime, refreshKey])
  const [result, setResult] = useState<Result<readonly SatelliteGrid[], typeof request>>()
  const active = result?.request === request ? result : undefined
  useEffect(() => {
    if (startTime == null || active) return
    let current = true
    loadCloudReplaySeries(startTime).then(
      (data) => {
        if (current) setResult({ request, data })
      },
      () => {
        if (current) setResult({ request, data: null, error: 'The satellite replay could not be loaded.' })
      },
    )
    return () => {
      current = false
    }
  }, [startTime, active, request])
  return {
    grid: active?.data?.[index] ?? null,
    previous: active?.data?.[index - 1] ?? null,
    loading: startTime != null && !active,
    error: active?.error ?? null,
  }
}

// A station batch or replay is loaded together. Seek synchronously so the map
// and storm canvas never see a transient empty frame between two loaded scans.
export function useRadar(selection: RadarSelection, index: number, enabled: boolean) {
  const [result, setResult] = useState<Result<RadarVolume[], RadarSelection>>()
  const current = result?.request === selection ? result : undefined
  useEffect(() => {
    if (!enabled || current) return
    let active = true
    loadRadarFrames(selection).then(
      (data) => {
        if (active) setResult({ request: selection, data })
      },
      (error: unknown) => {
        if (active)
          setResult({
            request: selection,
            data: null,
            error: error instanceof Error ? error.message : 'Unable to read scan.',
          })
      },
    )
    return () => {
      active = false
    }
  }, [enabled, selection, current])
  return {
    volume: enabled ? (current?.data?.[index] ?? null) : null,
    loading: enabled && !current,
    error: enabled ? current?.error : undefined,
  }
}

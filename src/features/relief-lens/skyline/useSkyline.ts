import { useEffect, useRef, useState } from 'react'
import {
  SKYLINE_BEARINGS,
  SKYLINE_TILE_BUDGET,
  STANDARD_REFRACTION,
  type PeakSight,
  type Skyline,
  type SkylinePeak,
} from '@pgmaps/geo-toolkit/terrain/skyline'
import { createSkylineClient, type SkylineClient } from './client'
import type { SkylineRequest, SkylineTiming } from './run'

export interface UseSkylineOptions {
  /** Where the viewer stands, or null for nowhere yet. */
  observer: { lng: number; lat: number } | null
  /** Eye above the ground, metres (default 1.6). */
  eyeMeters?: number
  /** How far to look (default 100 km, at most 200). */
  rangeKm?: number
  /** Refraction coefficient k: 0.13 (default), 0 or 0.25. */
  refraction?: number
  enabled?: boolean
  /** Which budget to read tiles within; by default a touch screen under 1024 px wide is a phone. */
  device?: 'phone' | 'desktop'
  /** Bearings swept (default 1440). */
  bearings?: number
  /** Also work out the ground seen and hidden, for shading on the map (default true). */
  seenGround?: boolean
  /** Named summits to judge; keep the array stable between renders. */
  peaks?: readonly SkylinePeak[]
  /** Change it to try again after an error. */
  retry?: number
}

export interface SkylineState {
  /** The latest skyline. While a new one is worked out the last stays, with `stale` true. */
  skyline: Skyline | null
  /** The peaks within range, judged on that skyline. */
  peaks: PeakSight[]
  status: 'idle' | 'loading' | 'ready' | 'error'
  /** The skyline is of an earlier request than the one asked for now. */
  stale: boolean
  /** How far the skyline reaches so far and what it took. */
  timing: SkylineTiming | null
  error: string | null
}

const NO_PEAKS: readonly SkylinePeak[] = []
/** A drag of the observer settles for this long before anything is read. */
const SETTLE_MS = 150

function thisDevice(): 'phone' | 'desktop' {
  return typeof matchMedia !== 'undefined' && matchMedia('(pointer: coarse) and (max-width: 1023px)').matches
    ? 'phone'
    : 'desktop'
}

const startClient = () =>
  createSkylineClient(
    () => new Worker(new URL('./skyline.worker.ts', import.meta.url), { type: 'module' }),
    async (reply) => (await import('./here')).serveMapterhornSkylines(reply),
  )

/**
 * The skyline from a place, in stages: what stands within a few kilometres first, then the whole
 * range. A change of place or setting cancels the run under way.
 */
export function useSkyline({
  observer,
  eyeMeters = 1.6,
  rangeKm = 100,
  refraction = STANDARD_REFRACTION,
  enabled = true,
  device,
  bearings = SKYLINE_BEARINGS,
  seenGround = true,
  peaks = NO_PEAKS,
  retry = 0,
}: UseSkylineOptions): SkylineState {
  const client = useRef<SkylineClient | null>(null)
  const latestPeaks = useRef(peaks)
  const [state, setState] = useState<Omit<SkylineState, 'stale'> & { key: string | null }>({
    skyline: null,
    peaks: [],
    status: 'idle',
    timing: null,
    error: null,
    key: null,
  })
  const lng = observer?.lng,
    lat = observer?.lat
  const kind = device ?? thisDevice()
  let request: SkylineRequest | null = null
  if (enabled && lng !== undefined && lat !== undefined)
    request = {
      observer: { lng, lat, eyeMeters },
      rangeMeters: rangeKm * 1000,
      refraction,
      maxTiles: SKYLINE_TILE_BUDGET[kind],
      bearings,
      seenCells: seenGround ? (kind === 'phone' ? 448 : 640) : null,
    }
  const key = request && JSON.stringify([request, retry])

  useEffect(
    () => () => {
      client.current?.dispose()
      client.current = null
    },
    [],
  )

  useEffect(() => {
    if (!key) {
      client.current?.cancel()
      setState((old) => ({ ...old, status: 'idle', error: null }))
      return
    }
    const [asked] = JSON.parse(key) as [SkylineRequest]
    setState((old) => ({ ...old, status: 'loading', error: null }))
    client.current?.cancel()
    const timer = setTimeout(() => {
      client.current ??= startClient()
      client.current.run(asked, latestPeaks.current, {
        update: (update) =>
          setState({
            skyline: update.skyline,
            peaks: update.peaks,
            timing: update.timing,
            status: update.final ? 'ready' : 'loading',
            error: null,
            key,
          }),
        peaks: (sights) => setState((old) => ({ ...old, peaks: sights })),
        error: (message) => setState((old) => ({ ...old, status: 'error', error: message })),
      })
    }, SETTLE_MS)
    return () => clearTimeout(timer)
  }, [key])

  useEffect(() => {
    latestPeaks.current = peaks
    client.current?.setPeaks(peaks)
  }, [peaks])

  return {
    skyline: state.skyline,
    peaks: state.peaks,
    status: state.status,
    timing: state.timing,
    error: state.error,
    stale: state.skyline !== null && state.key !== key,
  }
}

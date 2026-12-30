import { useEffect, useMemo, useRef, useState } from 'react'
import {
  catalogue,
  cloudAcquisition,
  scanUrls,
  type SatelliteBounds,
  type SatelliteGrid,
  type SatelliteReply,
  type SatelliteRequest,
  type SatelliteSource,
} from './satelliteGrid'

export type { SatelliteBounds, SatelliteGrid, SatelliteSource } from './satelliteGrid'

interface SatelliteOptions {
  source: SatelliteSource | null
  /** Nominal frame of the active GOES IR timeline, UTC milliseconds. */
  time: number | null
  bounds: SatelliteBounds
  refreshKey?: number
}

interface SatelliteStatus {
  grid: SatelliteGrid | null
  loading: boolean
  error: string | null
}

const listings = new Map<string, { expires: number; scans: Map<number, string> }>()
const HOUR = 3_600_000

async function published(source: SatelliteSource, time: number, signal: AbortSignal, force = false) {
  const { url } = catalogue(source, time)
  const cached = listings.get(url)
  if (!force && cached && cached.expires > Date.now()) return cached.scans
  const list = await fetch(url, { signal, cache: 'no-cache' })
  if (!list.ok) throw new Error('NOAA cloud catalogue unavailable.')
  const scans = scanUrls(source, time, await list.text())
  signal.throwIfAborted()
  // One small S3 directory per hour. Cache only completed listings. The
  // current and preceding hour can still be receiving new scans.
  if (listings.size >= 16) listings.delete(listings.keys().next().value!)
  const ttl = Date.now() - time < 2 * HOUR ? 120_000 : HOUR
  listings.set(url, { scans, expires: Date.now() + ttl })
  return scans
}

async function download(source: SatelliteSource, time: number, signal: AbortSignal, radarTime?: number) {
  const { site, url } = catalogue(source, time)
  // The IR service can publish a time just before its height scan appears.
  // A manual retry must recheck a missing key even within the listing TTL.
  const cached = listings.get(url)
  const sourceUrl = (await published(source, time, signal, !!cached && !cached.scans.has(time))).get(time)
  if (!sourceUrl)
    throw new Error(
      radarTime != null
        ? 'No NOAA cloud heights published for this radar scan. Retry later or select an earlier scan.'
        : 'No NOAA cloud height scan at this infrared time.',
    )
  // A first radial in the gap between ABI scans has no match. Avoid
  // fetching the full disk, then check the NetCDF again after decoding.
  if (radarTime != null) {
    const window = cloudAcquisition(sourceUrl.slice(sourceUrl.lastIndexOf('/') + 1))
    if (!window || window.mode !== 6 || !(window.start <= radarTime && radarTime <= window.end))
      throw new Error('The first radar radial falls outside the GOES acquisition window. Try another scan.')
  }
  const file = await fetch(sourceUrl, { signal })
  if (!file.ok) throw new Error('NOAA cloud scan unavailable.')
  if (Number(file.headers.get('content-length')) > 12_000_000) throw new Error('Unexpected NOAA cloud scan size.')
  const buffer = await file.arrayBuffer()
  if (!buffer.byteLength || buffer.byteLength > 12_000_000) throw new Error('Unexpected NOAA cloud scan size.')
  return { site, sourceUrl, buffer }
}

function cloudReader() {
  return new Worker(new URL('./satellite.worker.ts', import.meta.url), { type: 'module' })
}

/** One explicitly requested radar comparison. There is no rolling timeline or background polling. */
export async function loadSatellitePatch(
  request: Pick<SatelliteRequest, 'source' | 'time' | 'bounds'> & { target: { width: number; height: number } },
  radarTime: number,
  signal?: AbortSignal,
): Promise<SatelliteGrid> {
  signal?.throwIfAborted()
  const controller = new AbortController()
  const cancel = () => controller.abort(signal?.reason)
  signal?.addEventListener('abort', cancel, { once: true })
  const timeout = setTimeout(() => controller.abort(new Error('NOAA cloud scan timed out.')), 60_000)
  let reader: Worker | undefined
  try {
    const scan = await download(request.source, request.time, controller.signal, radarTime)
    controller.signal.throwIfAborted()
    const worker = cloudReader()
    reader = worker
    return await new Promise<SatelliteGrid>((resolve, reject) => {
      controller.signal.onabort = () => reject(controller.signal.reason)
      worker.onerror = () => reject(new Error('Could not start the NOAA cloud reader.'))
      worker.onmessage = ({ data }: MessageEvent<SatelliteReply>) => {
        if ('error' in data) reject(new Error(data.error))
        else resolve(data.grid)
      }
      worker.postMessage({ ...request, ...scan, id: 1 } satisfies SatelliteRequest, [scan.buffer])
    })
  } finally {
    clearTimeout(timeout)
    signal?.removeEventListener('abort', cancel)
    reader?.terminate()
  }
}

interface TimesStatus {
  times: number[]
  loading: boolean
  error: string | null
}

/** If the IR service is offline the height product still has a time axis.
 * Include only actual NOAA keys from the rolling three-hour window. */
export function useSatelliteTimes(source: SatelliteSource | null, refreshKey = 0): TimesStatus {
  // Returning to the same satellite starts a new rolling window. Only the
  // individual hour listings can be reused, subject to their own expiry.
  const request = useMemo(() => ({ source, refreshKey }), [source, refreshKey])
  const [status, setStatus] = useState<(TimesStatus & { request: typeof request }) | null>(null)
  useEffect(() => {
    if (!request.source) return
    let timer: ReturnType<typeof setTimeout>
    let active = true
    let controller: AbortController
    async function load(current: SatelliteSource, force = false) {
      controller = new AbortController()
      const timeout = setTimeout(() => controller.abort(), 60_000)
      const now = Date.now()
      const hours = await Promise.allSettled(
        [0, 1, 2, 3].map((offset) => published(current, now - offset * HOUR, controller.signal, force)),
      )
      clearTimeout(timeout)
      if (!active) return
      const times = hours
        .flatMap((hour) => (hour.status === 'fulfilled' ? [...hour.value.keys()] : []))
        .filter((time) => time >= now - 3 * HOUR && time <= now)
        .sort((a, b) => a - b)
      const error = times.length ? null : 'No recent NOAA cloud height scans available. Refresh to retry.'
      setStatus({ request, times, loading: false, error })
      timer = setTimeout(() => void load(current), 5 * 60_000)
    }
    void load(request.source, request.refreshKey !== 0)
    return () => {
      active = false
      controller.abort()
      clearTimeout(timer)
    }
  }, [request])
  return status?.request === request ? status : { times: [], loading: !!source, error: null }
}

/** One worker for the active view, with stale fetches aborted and late replies ignored. */
export function useSatelliteGrid({ source, time, bounds, refreshKey = 0 }: SatelliteOptions): SatelliteStatus {
  const [result, report] = useState<(SatelliteStatus & { key: string }) | null>(null)
  const next = useRef(0)
  const reader = useRef<Worker | null>(null)
  const [west, south, east, north] = bounds
  const enabled = !!source && time !== null
  const key = [source, time, west, south, east, north, refreshKey].join('|')
  useEffect(
    () => () => {
      reader.current?.terminate()
      reader.current = null
    },
    [enabled],
  )

  useEffect(() => {
    if (!source || time === null) return
    const id = ++next.current
    const controller = new AbortController()
    const { signal } = controller
    const timeout = setTimeout(() => fail('NOAA cloud scan timed out.'), 60_000)
    function fail(error: string) {
      if (signal.aborted) return
      clearTimeout(timeout)
      controller.abort()
      report({ key, error, loading: false, grid: null })
    }
    async function load(source: SatelliteSource, time: number) {
      const scan = await download(source, time, signal)
      if (signal.aborted) return
      const worker = (reader.current ??= cloudReader())
      worker.onerror = () => {
        worker.terminate()
        reader.current = null
        fail('Could not start the NOAA cloud reader.')
      }
      worker.onmessage = ({ data }: MessageEvent<SatelliteReply>) => {
        if (signal.aborted || data.id !== id) return
        clearTimeout(timeout)
        if ('error' in data) fail(data.error)
        else report({ key, grid: data.grid, loading: false, error: null })
      }
      const request: SatelliteRequest = { ...scan, id, source, time, bounds: [west, south, east, north] }
      worker.postMessage(request, [scan.buffer])
    }
    void load(source, time).catch((err) => fail(err instanceof Error ? err.message : 'NOAA cloud data unavailable.'))
    return () => {
      clearTimeout(timeout)
      controller.abort()
    }
  }, [source, time, key, west, south, east, north])
  if (enabled && result?.key === key) return result
  return { grid: null, loading: enabled, error: null }
}

/**
 * A NEXRAD site's scan for the weather page: finds the scan at or before the page's time in
 * Unidata's bucket, fetches it, and has the worker decode and grid it. The last scan stays on show
 * while the next is read (a change of time, site or product), a newer request aborts the older,
 * and decoded scans are kept, so stepping back and forth through the timeline reads nothing twice.
 */
import { useEffect, useState } from 'react'
import type { Level3Kind, Level3Scale } from '@pgmaps/geo-toolkit/radar'
import { keyAtOrBefore, level3FileUrl, level3ListUrl, readBucketKeys, type NexradKind } from '@/lib/weather/nexrad'

export interface DecodedScan {
  code: number
  kind: Level3Kind
  station: string | null
  latitude: number
  longitude: number
  scanTime: string
  elevationDegrees: number
  vcp: number
  rangeKm: number
  scale: Level3Scale
  /** The grid is `size × size` codes over `corners` (north-west first, clockwise). */
  size: number
  corners: [[number, number], [number, number], [number, number], [number, number]]
  codes: Uint8Array
}

export interface NexradDecodeRequest {
  id: number
  bytes: ArrayBuffer
}

export type NexradDecodeReply = { id: number; ok: true; scan: DecodedScan } | { id: number; ok: false; error: string }

/** Decoded scans kept: about 3 MB each at full range, so a timeline's worth at one site. */
export const SCANS_KEPT = 16
/** A day's listing is read again after this long while the page follows the latest scan. */
export const LISTING_TTL_MS = 2 * 60_000

let worker: Worker | null = null
let nextId = 1
const waiting = new Map<number, { resolve: (scan: DecodedScan) => void; reject: (error: Error) => void }>()

function decode(bytes: ArrayBuffer): Promise<DecodedScan> {
  if (!worker) {
    worker = new Worker(new URL('./nexrad.worker.ts', import.meta.url), { type: 'module' })
    worker.onmessage = (event: MessageEvent<NexradDecodeReply>) => {
      const reply = event.data
      const entry = waiting.get(reply.id)
      if (!entry) return
      waiting.delete(reply.id)
      if (reply.ok) entry.resolve(reply.scan)
      else entry.reject(new Error(reply.error))
    }
  }
  const id = nextId++
  return new Promise((resolve, reject) => {
    waiting.set(id, { resolve, reject })
    worker!.postMessage({ id, bytes } satisfies NexradDecodeRequest, [bytes])
  })
}

const scans = new Map<string, DecodedScan>()
function keepScan(key: string, scan: DecodedScan) {
  scans.delete(key)
  scans.set(key, scan)
  while (scans.size > SCANS_KEPT) scans.delete(scans.keys().next().value!)
}

const listings = new Map<string, { keys: string[]; readAt: number }>()
async function listKeys(site: string, kind: NexradKind, day: Date, signal: AbortSignal, fresh: boolean) {
  const url = level3ListUrl(site, kind, day)
  const known = listings.get(url)
  if (known && (!fresh || Date.now() - known.readAt < LISTING_TTL_MS)) return known.keys
  const response = await fetch(url, { signal })
  if (!response.ok) throw new Error(`The NEXRAD bucket answered ${response.status}.`)
  const keys = readBucketKeys(await response.text())
  listings.set(url, { keys, readAt: Date.now() })
  return keys
}

/** The scan's key: today's listing (of `at`'s UTC day), or the day before when the day's first scan is later. */
async function findKey(site: string, kind: NexradKind, at: string | null, signal: AbortSignal) {
  const day = at ? new Date(at) : new Date()
  // A listing is final once its day is over; today's grows.
  const today = new Date().toISOString().slice(0, 10) === day.toISOString().slice(0, 10)
  const found = keyAtOrBefore(await listKeys(site, kind, day, signal, today), at)
  if (found) return found
  const before = new Date(day.getTime() - 86_400_000)
  return keyAtOrBefore(await listKeys(site, kind, before, signal, false), at)
}

async function readScan(key: string, signal: AbortSignal): Promise<DecodedScan> {
  const kept = scans.get(key)
  if (kept) return kept
  const response = await fetch(level3FileUrl(key), { signal })
  if (!response.ok) throw new Error(`The NEXRAD bucket answered ${response.status} for ${key}.`)
  const scan = await decode(await response.arrayBuffer())
  keepScan(key, scan)
  return scan
}

export interface NexradRequest {
  site: string
  kind: NexradKind
  /** The page's time; null follows the latest scan. */
  at: string | null
}

export interface NexradScanState {
  /** The scan on show (it may be the previous request's while the next loads). */
  scan: (DecodedScan & { key: string; site: string }) | null
  loading: boolean
  error: string | null
}

/** Read again this often while following the latest scan (sites scan every 4–10 minutes). */
export const FOLLOW_REFRESH_MS = 2 * 60_000

export function useNexradScan(request: NexradRequest | null): NexradScanState {
  const asked = request ? `${request.site}|${request.kind}|${request.at ?? 'latest'}` : null
  const [state, setState] = useState<{
    asked: string | null
    scan: NexradScanState['scan']
    error: string | null
  }>({ asked: null, scan: null, error: null })
  const [tick, setTick] = useState(0)
  const following = request !== null && request.at === null

  useEffect(() => {
    if (!following) return
    const timer = setInterval(() => setTick((value) => value + 1), FOLLOW_REFRESH_MS)
    return () => clearInterval(timer)
  }, [following])

  useEffect(() => {
    if (!asked) return
    const [site, kind, at] = asked.split('|') as [string, NexradKind, string]
    const controller = new AbortController()
    findKey(site, kind, at === 'latest' ? null : at, controller.signal)
      .then(async (found) => {
        if (!found) throw new Error(`No ${site} scan in the bucket at or before this time.`)
        const scan = await readScan(found.key, controller.signal)
        if (!controller.signal.aborted) setState({ asked, scan: { ...scan, key: found.key, site }, error: null })
      })
      .catch((error: unknown) => {
        if (controller.signal.aborted) return
        // Keep the scan on show: a failed read reports itself, it does not blank the map.
        setState((current) => ({
          asked,
          scan: current.scan,
          error: error instanceof Error ? error.message : String(error),
        }))
      })
    return () => controller.abort()
  }, [asked, tick])

  return {
    scan: request ? state.scan : null,
    loading: asked !== null && state.asked !== asked,
    error: state.asked === asked ? state.error : null,
  }
}

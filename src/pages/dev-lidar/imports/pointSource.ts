import type { LidarControl } from 'maplibre-gl-lidar'
import { COPC_INDEX_LIMITS } from '@pgmaps/geo-toolkit/point-clouds/copc-index'
import { crsDefinition, projectedCrsDefinition } from '@/lib/geo/projectedCrs'
import { lasWktCrs } from '@/lib/lidar/lasHeader'
import type { LasSlices } from '@/lib/lidar/lasInspect'
import type { FetchFn } from '@/lib/state/services'
import type { SurveyReview } from '../survey'
import { directCopc } from './regional'
import type { PointSource } from './types'
export const POINT_BUDGET = 750000

/** A compound WKT2 includes a vertical CRS. Only its horizontal component goes to proj4.
 * Leave other projections to the loader when PGMaps has no definition for them. */
function horizontalProjection(wkt: string) {
  const { epsg } = lasWktCrs(wkt)
  return epsg === null ? null : projectedCrsDefinition(epsg)
}

/** copc.js asks for a 64 KiB prefix even when the file itself is smaller. */
export function copcGetter(source: LasSlices, signal: AbortSignal) {
  // The Rust writer puts many tiny hierarchy pages together at the end. Keep one bounded
  // read per active source, beyond the prefix. Return copies so a worker can transfer them.
  const windowBytes = 64 * 1024
  let tail: { start: number; bytes: Promise<ArrayBuffer> } | undefined
  async function read(start: number, stop: number) {
    const bytes = await source.slice(start, stop).arrayBuffer()
    signal.throwIfAborted()
    if (bytes.byteLength !== stop - start) throw Error('Truncated COPC byte range.')
    return bytes
  }
  return async (start: number, end: number) => {
    signal.throwIfAborted()
    if (
      !Number.isSafeInteger(start) ||
      !Number.isSafeInteger(end) ||
      start < 0 ||
      start > source.size ||
      end < start ||
      (end > source.size && !(start === 0 && end === windowBytes)) ||
      end - start > COPC_INDEX_LIMITS.bytes
    )
      throw Error('Invalid or oversized COPC byte range.')
    const stop = Math.min(end, source.size)
    if (stop === start) return new Uint8Array()
    if (!tail && start >= windowBytes && source.size - start <= windowBytes)
      tail = { start, bytes: read(start, source.size) }
    if (tail && start >= tail.start) {
      const bytes = await tail.bytes
      signal.throwIfAborted()
      return new Uint8Array(bytes.slice(start - tail.start, stop - tail.start))
    }
    return new Uint8Array(await read(start, stop))
  }
}

export async function loadPointSource(
  control: Pick<LidarControl, 'loadPointCloud' | 'loadPointCloudStreaming' | 'loadPointCloudEptStreaming'>,
  source: PointSource,
  signal = new AbortController().signal,
  { fetch = globalThis.fetch, onSurvey }: { fetch?: FetchFn; onSurvey?: (survey: SurveyReview) => void } = {},
) {
  const options = { pointBudget: POINT_BUDGET, maxConcurrentRequests: 3 }
  if (source.kind === 'ept') return control.loadPointCloudEptStreaming(source.url!, options)
  if (source.kind === 'copc') {
    const slices =
      source.file ?? source.remoteSlices?.(signal) ?? (await directCopc(source.url!, fetch, signal, onSurvey))
    signal.throwIfAborted()
    const streaming = { ...options, horizontalProjection, getRange: copcGetter(slices, signal) }
    return control.loadPointCloudStreaming(source.file ?? source.url!, streaming)
  }
  // GeoLibre only looks for WKT. Forward the same header CRS used by the chunked reader
  // for a plain file, its overview and any detail crop. Preserve native WKT for other CRSs.
  const projection = source.epsg && crsDefinition(source.epsg)
  if (projection) {
    const full = { loadingMode: 'full' as const, projection }
    return control.loadPointCloud(source.file!, full)
  }
  return control.loadPointCloud(source.file!)
}

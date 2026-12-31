import type { LidarControl } from 'maplibre-gl-lidar'
import { COPC_INDEX_LIMITS } from '@pgmaps/geo-toolkit/point-clouds/copc-index'
import type { LasSlices } from '@/lib/lidar/lasInspect'
import type { PointSource } from './types'
export const POINT_BUDGET = 750000

/** copc.js asks for a 64 KiB prefix even when the file itself is smaller. */
export function copcGetter(source: LasSlices, signal: AbortSignal) {
  return async (start: number, end: number) => {
    signal.throwIfAborted()
    if (
      !Number.isSafeInteger(start) ||
      !Number.isSafeInteger(end) ||
      start < 0 ||
      start > source.size ||
      end < start ||
      end - start > COPC_INDEX_LIMITS.bytes
    )
      throw Error('Invalid or oversized COPC byte range.')
    const stop = Math.min(end, source.size)
    if (stop === start) return new Uint8Array()
    const bytes = await source.slice(start, stop).arrayBuffer()
    signal.throwIfAborted()
    if (bytes.byteLength !== stop - start) throw Error('Truncated COPC byte range.')
    return new Uint8Array(bytes)
  }
}

export async function loadPointSource(
  control: Pick<LidarControl, 'loadPointCloud' | 'loadPointCloudStreaming' | 'loadPointCloudEptStreaming'>,
  source: PointSource,
  signal = new AbortController().signal,
) {
  const options = { pointBudget: POINT_BUDGET, maxConcurrentRequests: 3 }
  if (source.kind === 'ept') return control.loadPointCloudEptStreaming(source.url!, options)
  if (source.kind === 'copc') {
    const slices = source.file ?? source.remoteSlices?.(signal)
    // The Vite adapter forwards getRange to copc.js for files and validated regional URLs.
    const streaming = slices ? { ...options, getRange: copcGetter(slices, signal) } : options
    return control.loadPointCloudStreaming(source.file ?? source.url!, streaming)
  }
  return control.loadPointCloud(source.file!)
}

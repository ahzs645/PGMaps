import proj4 from 'proj4'
import { projectionDefinition } from '@/lib/geo/projectedCrs'
import { SharedRequestCache } from '@/lib/sharedRequestCache'
import type { FetchFn } from '@/lib/state/services'
// NAD83(CSRS) / UTM 10N with the EPSG:1946 datum shift. Matches the pinned PROJ processing pipeline.
export const METRIC_CRS = projectionDefinition(3157)
export const toMetric = (lon: number, lat: number) => proj4('EPSG:4326', METRIC_CRS, [lon, lat])
export interface SourceGrid {
  width: number
  height: number
  bounds: number[]
  resolution: number
  values: Float32Array
  noData: number | null
}
const cache = new SharedRequestCache<SourceGrid>()

/** The map inspector and saved web pages use the very same validated 1 m source cells. */
export async function readAnalysisGrid(base: string, name: string, read: FetchFn, signal?: AbortSignal) {
  const response = await read(new URL('checksums.json', base).href, { signal })
  if (!response.ok) throw Error('Source checksums unavailable.')
  const sums = (await response.json()) as Record<string, { sha256?: string }>
  const hash = sums[name]?.sha256
  if (!hash || !/^[a-f0-9]{64}$/.test(hash)) throw Error('Missing source checksum for ' + name)
  return readSourceGrid(base, name, hash, signal)
}

/** `fetchSourceGrid` in a worker, or on this thread where there are no workers (unit tests). */
function readInWorker(url: string, name: string, hash: string, signal: AbortSignal): Promise<SourceGrid> {
  if (typeof Worker === 'undefined')
    return import('./sourceGridRead').then((read) => read.fetchSourceGrid(url, name, hash, signal))
  return new Promise((resolve, reject) => {
    const worker = new Worker(new URL('./sourceGrid.worker.ts', import.meta.url), { type: 'module' })
    const stop = () => {
      signal.removeEventListener('abort', abort)
      worker.terminate()
    }
    const abort = () => {
      stop()
      reject(signal.reason)
    }
    signal.addEventListener('abort', abort, { once: true })
    worker.onerror = () => {
      stop()
      reject(Error(`Source raster could not be read in this browser: ${name}`))
    }
    worker.onmessage = ({ data }: MessageEvent<{ grid?: SourceGrid; error?: string }>) => {
      stop()
      if (data.grid) resolve(data.grid)
      else reject(Error(data.error ?? `Source raster unavailable: ${name}`))
    }
    worker.postMessage({ url, name, hash })
  })
}

/**
 * The published grid `name` below `base`, checked against `hash`. Fetched, checked and decoded in a
 * worker (`sourceGrid.worker.ts`), once per address and hash. A cancelled inspection must not
 * interrupt a saved map still waiting for the same worker.
 */
export function readSourceGrid(base: string, name: string, hash: string, signal?: AbortSignal): Promise<SourceGrid> {
  const url = new URL(name, base).href
  return cache.load(url + hash, (shared) => readInWorker(url, name, hash, shared), signal)
}
export function sourceCell(grid: Pick<SourceGrid, 'bounds' | 'resolution' | 'width' | 'height'>, x: number, y: number) {
  const col = Math.floor((x - grid.bounds[0]) / grid.resolution),
    row = Math.floor((grid.bounds[3] - y) / grid.resolution)
  return col < 0 || row < 0 || col >= grid.width || row >= grid.height ? -1 : row * grid.width + col
}
export function sourceValue(grid: SourceGrid, index: number) {
  const v = grid.values[index]
  return index < 0 || !Number.isFinite(v) || v === grid.noData ? null : v
}

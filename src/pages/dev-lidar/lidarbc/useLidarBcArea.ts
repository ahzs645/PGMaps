import { useCallback, useEffect, useRef, useState } from 'react'
import type { LidarBcProduct } from '@/lib/lidar/bcLidarIndex'
import {
  hullRing,
  readAreaIndex,
  readTileEvidence,
  surveyKey,
  type AreaIndex,
  type AreaShape,
  type TileOutline,
} from '@/lib/lidar/lidarBcArea'
import { areaCoverage, type AreaCoverage, type TileCoverage } from '@/lib/lidar/lidarBcAreaCoverage'
import { lidarBcStatus, type LidarBcStatus } from '@/lib/lidar/lidarBcStatus'
import { measureDemFiles, type DemMeasure } from '@/lib/lidar/demFileCoverage'
import { readPointSample } from '@/lib/lidar/pointSample'

const aborted = (error: unknown) => error instanceof DOMException && error.name === 'AbortError'
const message = (error: unknown, fallback: string) => (error instanceof Error ? error.message : fallback)
/** `fetch` called unbound: the browser's refuses any `this` but the window. */
const fetcher: typeof fetch = (input, init) => fetch(input, init)

export interface AreaState {
  coverage: AreaCoverage | null
  /** The index as read, for measuring each block on its own. */
  index: AreaIndex | null
  /** `null` while reading, or when the status layer could not be read (`statusError`). */
  status: LidarBcStatus[] | null
  statusError: boolean
  loading: boolean
  error: string
  retry: () => void
}

interface AreaAnswer {
  shape: AreaShape
  attempt: number
  index: AreaIndex | null
  coverage: AreaCoverage | null
  error: string
}

/**
 * Every tile LidarBC lists under `shape`, measured, read again when the shape changes. Answers are
 * kept with the shape and attempt they were read for, so a new shape shows nothing of the last one.
 */
export function useLidarBcArea(shape: AreaShape | null): AreaState {
  const [attempt, setAttempt] = useState(0)
  const [answer, setAnswer] = useState<AreaAnswer | null>(null)
  const [status, setStatus] = useState<{ shape: AreaShape; list: LidarBcStatus[] | null } | null>(null)
  useEffect(() => {
    if (!shape) return
    const abort = new AbortController()
    // The status is extra: a failure there leaves the tiles and says "not read".
    Promise.resolve()
      .then(() =>
        lidarBcStatus(
          hullRing(shape.type === 'Polygon' ? shape.coordinates[0] : shape.coordinates.flatMap((p) => p[0])),
          fetcher,
          abort.signal,
        ),
      )
      .then((list) => setStatus({ shape, list }))
      .catch((e) => !aborted(e) && setStatus({ shape, list: null }))
    readAreaIndex(shape, fetcher, abort.signal)
      .then((index) => setAnswer({ shape, attempt, index, coverage: areaCoverage(shape, index), error: '' }))
      .catch(
        (e) =>
          !aborted(e) &&
          setAnswer({
            shape,
            attempt,
            index: null,
            coverage: null,
            error: message(e, 'The LidarBC index could not be read.'),
          }),
      )
    return () => abort.abort()
  }, [shape, attempt])
  const current = shape && answer?.shape === shape && answer.attempt === attempt ? answer : null
  const currentStatus = shape && status?.shape === shape ? status : null
  return {
    coverage: current?.coverage ?? null,
    index: current?.index ?? null,
    status: currentStatus?.list ?? null,
    statusError: !!currentStatus && currentStatus.list == null,
    loading: !!shape && !current,
    error: current?.error ?? '',
    retry: () => setAttempt((n) => n + 1),
  }
}

/**
 * For one picked raster tile, how much of it its survey's point-cloud tiles cover: at most that much
 * of the file holds elevations. Point clouds have nothing to check.
 */
export function useTileEvidence(product: LidarBcProduct, tile: TileOutline | null) {
  const [answer, setAnswer] = useState<{ tile: TileOutline; row: TileCoverage | null; error: string } | null>(null)
  const checks = !!tile && product.id !== 'pointcloud'
  useEffect(() => {
    if (!tile || product.id === 'pointcloud') return
    const abort = new AbortController()
    readTileEvidence(tile, fetcher, abort.signal)
      .then(({ pointClouds, pointCloudsElsewhere }) => {
        const coverage = areaCoverage(tile.geometry, {
          products: [
            { productId: 'pointcloud', tiles: pointClouds, truncated: false },
            { productId: product.id, tiles: [tile], truncated: false },
          ],
          pointCloudsElsewhere: { [surveyKey(tile.properties)]: pointCloudsElsewhere },
        })
        setAnswer({ tile, row: coverage.tiles.find((t) => t.productId === product.id) ?? null, error: '' })
      })
      .catch(
        (e) => !aborted(e) && setAnswer({ tile, row: null, error: message(e, 'The LidarBC index could not be read.') }),
      )
    return () => abort.abort()
  }, [tile, product.id])
  const current = checks && answer?.tile === tile ? answer : null
  return { row: current?.row ?? null, loading: checks && !current, error: current?.error ?? '' }
}

/**
 * Measures downloaded files over an area: GeoTIFFs in place, LAS/LAZ as an even sample of their points
 * (`readPointSample`, workers). The files stay until cleared and are measured again whenever the area
 * changes; a result belongs to the area and files it measured.
 */
export function useDemMeasure(shape: AreaShape | null) {
  const [files, setFiles] = useState<File[]>([])
  const [answer, setAnswer] = useState<{
    shape: AreaShape
    files: File[]
    result: DemMeasure | null
    error: string
  } | null>(null)
  const [progress, setProgress] = useState<{ shape: AreaShape; files: File[]; value: number } | null>(null)
  const [cancelled, setCancelled] = useState<{ shape: AreaShape; files: File[] } | null>(null)
  const abortRef = useRef<AbortController | null>(null)
  useEffect(() => {
    if (!shape || !files.length) return
    const abort = new AbortController()
    abortRef.current = abort
    measureDemFiles(files, shape, {
      signal: abort.signal,
      onProgress: (value) => !abort.signal.aborted && setProgress({ shape, files, value }),
      // A LAS/LAZ is read as an even sample of its points, in workers.
      readPoints: (file, signal) => readPointSample(file as File, { signal }),
    })
      .then((result) => !abort.signal.aborted && setAnswer({ shape, files, result, error: '' }))
      .catch(
        (e) =>
          !aborted(e) &&
          !abort.signal.aborted &&
          setAnswer({ shape, files, result: null, error: message(e, 'The files could not be read.') }),
      )
    return () => abort.abort()
  }, [shape, files])
  const mine = <T extends { shape: AreaShape; files: File[] }>(value: T | null) =>
    value && value.shape === shape && value.files === files ? value : null
  const current = mine(answer)
  const stopped = !!mine(cancelled)
  const run = useCallback((next: File[]) => setFiles(next), [])
  const clear = useCallback(() => setFiles([]), [])
  const cancel = useCallback(() => {
    abortRef.current?.abort()
    if (shape) setCancelled({ shape, files })
  }, [shape, files])
  return {
    /** The files to measure, for the conversion offered beside a LAZ. */
    files,
    result: current?.result ?? null,
    running: !!shape && files.length > 0 && !current && !stopped,
    progress: mine(progress)?.value ?? 0,
    error: current?.error ?? '',
    run,
    cancel,
    clear,
  }
}

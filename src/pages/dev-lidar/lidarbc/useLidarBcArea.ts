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
import { measureDemFiles, type DemMeasure, type MeasureFile } from '@/lib/lidar/demFileCoverage'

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

interface MeasureState {
  shape: AreaShape | null
  result: DemMeasure | null
  running: boolean
  progress: number
  error: string
}

/** Measures downloaded GeoTIFFs over an area, on request; a result belongs to the area it measured. */
export function useDemMeasure(shape: AreaShape | null) {
  const [state, setState] = useState<MeasureState>({
    shape: null,
    result: null,
    running: false,
    progress: 0,
    error: '',
  })
  const abortRef = useRef<AbortController | null>(null)
  // A new area stops a measurement of the last one.
  useEffect(() => () => abortRef.current?.abort(), [shape])
  const run = useCallback(
    (files: MeasureFile[]) => {
      if (!shape || !files.length) return
      abortRef.current?.abort()
      const abort = new AbortController()
      abortRef.current = abort
      setState({ shape, result: null, running: true, progress: 0, error: '' })
      measureDemFiles(files, shape, {
        signal: abort.signal,
        onProgress: (progress) => !abort.signal.aborted && setState((s) => ({ ...s, progress })),
      })
        .then((result) => !abort.signal.aborted && setState({ shape, result, running: false, progress: 1, error: '' }))
        .catch(
          (e) =>
            !aborted(e) &&
            !abort.signal.aborted &&
            setState({
              shape,
              result: null,
              running: false,
              progress: 0,
              error: message(e, 'The files could not be read.'),
            }),
        )
    },
    [shape],
  )
  const clear = useCallback(() => {
    abortRef.current?.abort()
    setState({ shape: null, result: null, running: false, progress: 0, error: '' })
  }, [])
  const current = state.shape === shape ? state : null
  return {
    result: current?.result ?? null,
    running: current?.running ?? false,
    progress: current?.progress ?? 0,
    error: current?.error ?? '',
    run,
    cancel: clear,
    clear,
  }
}

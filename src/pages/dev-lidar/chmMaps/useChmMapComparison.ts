import { useEffect, useMemo, useState } from 'react'
import { rasterDeps } from '@/components/raster-data/rasterDeps'
import { chmImageryDates, type ChmTileDates } from '@/lib/forestry/canopy/chmView'
import { compareWithLidar, sampleOnLidarGrid, type LidarGrid, type MapComparison } from '@/lib/lidar/chmMapComparison'
import { rasterSource } from '@/lib/rasterSources/catalogue'
import { readSourceWindows } from '@/lib/rasterSources/read'
import { colourCells } from '@/lib/rasterSources/style'
import type { RasterSource, RasterStyle } from '@/lib/rasterSources/types'
import { windowCellSizeM, windowCorners, type LonLatBounds, type RasterWindow } from '@/lib/rasterSources/window'
import { loadHeightDetail, maskEligible } from '../heightDetail'
import type { AnalysisSummary } from '../types'

/** The published maps the view compares, in panel order. Meta CHM v1 is listed but not readable here. */
export const COMPARED_MAPS = ['meta-chm-v2', 'eth-2020', 'meta-chm-v1'] as const
export type ComparedMapId = (typeof COMPARED_MAPS)[number]

/** The most cells read from one map over the tile: Meta CHM v2's ~0.6 m cells over 2.3 km² need about 6.4 million. */
const MAP_MAX_CELLS = 10_000_000

/** A picture of cells and the four lon/lat corners it is drawn at (NW, NE, SE, SW). */
export interface CornerPicture {
  image: ImageData
  coordinates: [[number, number], [number, number], [number, number], [number, number]]
}

export interface LidarSide {
  grid: LidarGrid
  picture: CornerPicture
}

export interface MapSide {
  source: RasterSource
  windows: RasterWindow[]
  pictures: CornerPicture[]
  cellM: number
  comparison: MapComparison
  /** Imagery dates under the tile where the map publishes them (Meta CHM v2's per-tile table). */
  dates: { from: string; to: string } | null
}

export type MapRead =
  | { state: 'loading' }
  | { state: 'unreadable'; source: RasterSource }
  | { state: 'error'; source: RasterSource; message: string }
  | { state: 'ready'; side: MapSide }

const aborted = (e: unknown) => (e as { name?: string })?.name === 'AbortError'
const message = (e: unknown, fallback: string) => (e instanceof Error && e.message ? e.message : fallback)

let datesTable: Promise<ChmTileDates> | null = null
const metaDates = () =>
  (datesTable ??= import('@/lib/forestry/canopy/metaChmDates.bc.generated.json').then(
    (m) => m.default as unknown as ChmTileDates,
  ))

function picture(
  cells: ArrayLike<number>,
  width: number,
  height: number,
  style: RasterStyle,
  coordinates: CornerPicture['coordinates'],
  options: Parameters<typeof colourCells>[3] & {},
  values?: RasterSource['values'],
): CornerPicture {
  const rgba = colourCells(cells, style, values, options)
  return { image: new ImageData(rgba, width, height), coordinates }
}

/**
 * The tile's own 1 m LiDAR canopy height model against each published map over the same ground:
 * each map read live over the tile's box on its own grid, drawn there, and sampled on the LiDAR
 * grid only for the figures (`chmMapComparison.ts`).
 */
export function useChmMapComparison(analysisBase: string, summary: AnalysisSummary | null, style: RasterStyle | null) {
  const [lidar, setLidar] = useState<{ side: LidarSide | null; error: string | null }>({ side: null, error: null })
  const [reads, setReads] = useState<Partial<Record<ComparedMapId, MapRead>>>({})
  const sha = summary?.source_sha256 ?? ''
  const bounds = summary?.bounds_wgs84
  const boundsKey = bounds?.join(',') ?? ''

  useEffect(() => {
    if (!sha || !style) return
    let live = true
    setLidar({ side: null, error: null })
    loadHeightDetail(analysisBase, sha)
      .then(({ grid, mask, metadata }) => {
        if (!live) return
        const heights = new Float32Array(grid.width * grid.height)
        for (let i = 0; i < heights.length; i++) {
          const v = grid.values[i]
          heights[i] = maskEligible(mask, i) && Number.isFinite(v) && v !== grid.noData ? v : NaN
        }
        const epsg = Number(metadata.grid.crs.replace('EPSG:', ''))
        const corners = metadata.coordinates as CornerPicture['coordinates']
        setLidar({
          side: {
            grid: {
              epsg,
              bounds: grid.bounds,
              resolution: grid.resolution,
              width: grid.width,
              height: grid.height,
              heights,
            },
            picture: picture(heights, grid.width, grid.height, style, corners, { size: 128 }),
          },
          error: null,
        })
      })
      .catch(
        (e) => live && setLidar({ side: null, error: message(e, 'The tile’s canopy height model could not be read.') }),
      )
    return () => {
      live = false
    }
  }, [analysisBase, sha, style])

  const grid = lidar.side?.grid ?? null
  useEffect(() => {
    if (!grid || !bounds || !style) return
    const controller = new AbortController()
    const box = [...bounds] as LonLatBounds
    for (const id of COMPARED_MAPS) {
      const source = rasterSource(id)
      if (!source) continue
      if (source.access.kind === 'none') {
        setReads((p) => ({ ...p, [id]: { state: 'unreadable', source } }))
        continue
      }
      setReads((p) => ({ ...p, [id]: { state: 'loading' } }))
      Promise.all([
        readSourceWindows(source, box, { maxCells: MAP_MAX_CELLS }, rasterDeps(controller.signal)),
        source.access.kind === 'quadkey-cog' ? metaDates().catch(() => null) : Promise.resolve(null),
      ])
        .then(([windows, table]) => {
          if (controller.signal.aborted) return
          if (!windows.length) throw Error(`${source.label} holds no cells over this tile.`)
          const lat = (box[1] + box[3]) / 2
          const cellM = Math.abs(windowCellSizeM(windows[0], lat)[0])
          const sampled = sampleOnLidarGrid(grid, windows, source.values)
          const pictures = windows.map((w) =>
            picture(
              w.data,
              w.width,
              w.height,
              source.style ?? style,
              windowCorners(w),
              { nodata: w.nodata, size: 256 },
              source.values,
            ),
          )
          const span = table ? chmImageryDates(box, table) : null
          setReads((p) => ({
            ...p,
            [id]: {
              state: 'ready',
              side: {
                source,
                windows,
                pictures,
                cellM,
                comparison: compareWithLidar(grid, sampled, cellM),
                dates: span ? { from: span.from, to: span.to } : null,
              },
            },
          }))
        })
        .catch((e) => {
          if (aborted(e) || controller.signal.aborted) return
          setReads((p) => ({
            ...p,
            [id]: { state: 'error', source, message: message(e, `${source.label} could not be read.`) },
          }))
        })
    }
    return () => controller.abort()
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [grid, boundsKey, style])

  return useMemo(() => ({ lidar, reads }), [lidar, reads])
}

/// <reference lib="webworker" />
/** Runs `tileChm.ts` on a LAS/LAZ `File` off the page, read a chunk at a time. */
import { createLazPerf } from 'laz-perf'
import wasmUrl from 'laz-perf/lib/web/laz-perf.wasm?url'
import batchUrl from './laz_batch.wasm?url'
import { pointDecoderFactory } from './lazBatch'
import heightUrl from './canopy_height.wasm?url'
import { loadHeightFactory } from './heightWasm'
import { inspectLas } from './lasInspect'
import { planLargeLaz, type NativeBox } from './largeLaz'
import { chmGeoTiff } from './chmGeoTiff'
import type { TiffFormat } from '../geotiff/writeGeoTiff'
import { loadTiffCodecs } from '../geotiffCodecs'
import { CHM_MAX_HEIGHT_M, groundNear, tileChm, type ChmGrid, type GroundPoints, type TileChmStats } from './tileChm'
import { gridSummary } from './tileChmFolder'

/** The longest side of the picture a finished tile is drawn with on the map. */
const PREVIEW_MAX = 512

/** The grid shrunk by taking the highest cell in each block, for drawing. */
function preview(grid: ChmGrid) {
  const step = Math.max(1, Math.ceil(Math.max(grid.width, grid.height) / PREVIEW_MAX))
  const width = Math.ceil(grid.width / step),
    height = Math.ceil(grid.height / step)
  const values = new Float32Array(width * height).fill(NaN)
  for (let row = 0; row < grid.height; row++)
    for (let col = 0; col < grid.width; col++) {
      const v = grid.values[row * grid.width + col]
      const at = Math.floor(row / step) * width + Math.floor(col / step)
      if (v === v && !(values[at] >= v)) values[at] = v
    }
  return { width, height, step, values }
}

export type TileChmJob =
  | {
      id: number
      type: 'chm'
      file: File
      ownGround?: Int32Array[]
      rustHeights?: boolean
      extraGround?: GroundPoints[]
      box?: NativeBox
      format?: TiffFormat
    }
  | { id: number; type: 'ground'; file: File; boxes: NativeBox[]; cacheBytes?: number }
export type TileChmReply =
  | { id: number; type: 'progress'; phase: string; done: number; total: number }
  | {
      id: number
      type: 'chm'
      grid: Omit<ChmGrid, 'values'>
      tif: Uint8Array
      preview: { width: number; height: number; step: number; values: Float32Array }
      summary: { filledCells: number; maxHeightM: number | null }
      stats: TileChmStats
      epsg: number | null
    }
  | {
      id: number
      type: 'ground'
      ground: GroundPoints
      ownGround?: Int32Array[]
      decompression?: TileChmStats['decompression']
    }
  | { id: number; type: 'error'; message: string }

const scope = globalThis as unknown as DedicatedWorkerGlobalScope
const pointDecoder = pointDecoderFactory(() => createLazPerf({ locateFile: () => wasmUrl }), batchUrl)
let heights: ReturnType<typeof loadHeightFactory> | undefined

scope.onmessage = async ({ data: job }: MessageEvent<TileChmJob>) => {
  try {
    const plan = await planLargeLaz(job.file, await inspectLas(job.file))
    const module = plan.header.compressed ? await pointDecoder(plan) : null
    const decompression = (passes: number) => {
      if (!module) return undefined
      const { batchCalls, batchPoints } = 'decodeXYZ' in module ? module : { batchCalls: 0, batchPoints: 0 }
      return { batchCalls, batchPoints, pointCalls: passes * plan.header.points - batchPoints }
    }
    const read = async (c: { start: number; bytes: number }) =>
      new Uint8Array(await job.file.slice(c.start, c.start + c.bytes).arrayBuffer())
    if (job.type === 'ground') {
      let last = 0
      const { xy, z, ownGround } = await groundNear(
        module,
        plan,
        read,
        job.boxes,
        (done, total) => {
          const t = Date.now()
          if (done < total && t - last < 250) return
          last = t
          scope.postMessage({ id: job.id, type: 'progress', phase: 'edges', done, total } satisfies TileChmReply)
        },
        undefined,
        job.cacheBytes,
      )
      const reply: TileChmReply = {
        id: job.id,
        type: 'ground',
        ground: { xy, z },
        ownGround,
        decompression: decompression(1),
      }
      scope.postMessage(reply, [xy.buffer, z.buffer, ...(ownGround ?? []).map((c) => c.buffer)])
      return
    }
    let last = 0
    const { grid, stats } = await tileChm({
      module,
      plan,
      read,
      ownGround: job.ownGround,
      heightFactory: job.rustHeights ? await (heights ??= loadHeightFactory(heightUrl)) : undefined,
      extraGround: job.extraGround,
      box: job.box,
      onProgress: (phase, done, total) => {
        // These transferred buffers are private to this job. Release the raw points
        // before the triangulation and its spatial index are allocated.
        if (phase === 'triangulate' && job.ownGround) job.ownGround.length = 0
        const t = Date.now()
        // Triangulation starts immediately after the final ground chunk and
        // runs synchronously. Don't leave the sidebar at 100% ground while it runs.
        if (done > 0 && done < total && t - last < 250) return
        last = t
        scope.postMessage({ id: job.id, type: 'progress', phase, done, total } satisfies TileChmReply)
      },
    })
    stats.decompression = decompression(job.ownGround ? 1 : 2)
    if (!plan.epsg) throw Error('The file names no CRS (EPSG code), so its canopy model cannot be placed on a map.')
    scope.postMessage({ id: job.id, type: 'progress', phase: 'writing', done: 0, total: 1 } satisfies TileChmReply)
    const codecs = job.format ? await loadTiffCodecs(job.format) : undefined
    const tif = chmGeoTiff(
      grid,
      plan.epsg,
      `Canopy height (m): highest return in each ${grid.cellM} m cell above a ground TIN (classes 2 and 9), 0 to ${CHM_MAX_HEIGHT_M} m, from ${job.file.name}`,
      job.format,
      codecs,
    )
    const small = preview(grid)
    const meta = { west: grid.west, north: grid.north, width: grid.width, height: grid.height, cellM: grid.cellM }
    const reply: TileChmReply = {
      id: job.id,
      type: 'chm',
      grid: meta,
      tif,
      preview: small,
      summary: gridSummary(grid.values),
      stats,
      epsg: plan.epsg,
    }
    scope.postMessage(reply, [tif.buffer, small.values.buffer])
  } catch (error) {
    scope.postMessage({
      id: job.id,
      type: 'error',
      message: error instanceof Error ? error.message : String(error),
    } satisfies TileChmReply)
  }
}

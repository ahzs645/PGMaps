import type { SurfaceGrid } from '@pgmaps/geo-toolkit/analysis/surface-grid'
import { bareEarthRgba } from '@/lib/rasterSources/terrain'
import { madeUpGround } from './creek'
import { readGround, type Ground } from './ground'
import { drain, traceCreek, type Drainage, type TracedCreek, type TraceOptions } from './terrain'

/** `open` reads the ground, `drain` works out where its water goes and draws it, `trace` follows one creek in that. */
export type TerrainRequest =
  | { kind: 'open'; file: Blob | null; drain: boolean }
  | { kind: 'trace'; id: number; options: TraceOptions }

/** The ground shaded, with the streams on it, for a map. */
export interface TerrainPicture {
  width: number
  height: number
  rgba: Uint8ClampedArray<ArrayBuffer>
  /** Its edges in the ground's metres. */
  west: number
  north: number
  east: number
  south: number
}
export type TerrainReply =
  | { kind: 'open'; ground: Ground; picture: TerrainPicture | null }
  | { kind: 'trace'; id: number; creek: TracedCreek }
  | { kind: 'error'; id: number | null; reason: string }

const MOST_ACROSS = 1600
/** Streams are drawn from here, m²: enough ground for a hollow to hold water, few enough lines to see the creek. */
const STREAM_M2 = 10000
const STREAM = [37, 99, 235] as const

let drainage: Drainage | null = null

function pictureOf({ grid, accumulation }: Drainage): TerrainPicture {
  const thin = Math.max(1, Math.ceil(Math.max(grid.width, grid.height) / MOST_ACROSS))
  const [width, height] = [Math.floor(grid.width / thin), Math.floor(grid.height / thin)]
  const cell = grid.cellM * thin
  const values = new Float32Array(width * height)
  const gathered = new Float64Array(width * height)
  for (let row = 0; row < height; row++)
    for (let col = 0; col < width; col++) {
      const at = row * width + col
      values[at] = grid.values[row * thin * grid.width + col * thin]
      // The most of the cells this one stands for, so a stream one cell wide is not lost between them.
      for (let down = 0; down < thin; down++)
        for (let over = 0; over < thin; over++)
          gathered[at] = Math.max(gathered[at], accumulation[(row * thin + down) * grid.width + col * thin + over])
    }
  const rgba = bareEarthRgba({ width, height, values, cellSizeM: new Float64Array(height).fill(cell) }, 'hillshade')
  gathered.forEach((area, at) => {
    if (area >= STREAM_M2) rgba.set(STREAM, at * 4)
  })
  const [west, north] = [grid.origin[0] - grid.cellM / 2, grid.origin[1] + grid.cellM / 2]
  return { width, height, rgba, west, north, east: west + width * cell, south: north - height * cell }
}

const made = (grid: SurfaceGrid): Ground => ({ grid, epsg: null })

self.onmessage = async ({ data }: MessageEvent<TerrainRequest>) => {
  const reply = (message: TerrainReply, transfer: Transferable[] = []) => self.postMessage(message, { transfer })
  try {
    if (data.kind === 'open') {
      const ground = data.file ? await readGround(await data.file.arrayBuffer()) : made(madeUpGround())
      if (!data.drain) {
        reply({ kind: 'open', ground, picture: null }, [ground.grid.values.buffer as ArrayBuffer])
        return
      }
      drainage = drain(ground.grid)
      const picture = pictureOf(drainage)
      // The grid stays here too, for the creeks traced in it.
      reply({ kind: 'open', ground, picture }, [picture.rgba.buffer])
    } else if (drainage) reply({ kind: 'trace', id: data.id, creek: traceCreek(drainage, data.options) })
  } catch (error) {
    const reason = error instanceof Error ? error.message : 'The terrain could not be read.'
    reply({ kind: 'error', id: data.kind === 'trace' ? data.id : null, reason })
  }
}

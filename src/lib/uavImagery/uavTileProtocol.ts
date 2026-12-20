/**
 * UAV orthophotos as MapLibre raster tiles (`pgmaps-uav://{set}/{z}/{x}/{y}`): the page registers a set
 * of images under a name (`registerUavTileSet`) before it mounts the layer; each tile request finds the
 * images under the tile here and hands them to a worker (`uavTiles.worker.ts`), which reads and warps
 * them. A tile with no image under it is answered at once, clear, without the worker. MapLibre asks for
 * tiles as the map moves, keeps loaded parents and children drawn while new ones load, aborts a tile
 * that leaves the view (the abort reaches the worker's read) and caches the rest. The pattern is
 * Sentinel-2's (`src/lib/sentinel2/tileProtocol.ts`). Browser only.
 */
import * as maplibregl from 'maplibre-gl'
import { imagesForTile, parseUavTileUrl, UAV_TILE_PROTOCOL, UAV_TILE_SIZE, type UavTileImage } from './uavTiles'
import type { UavTileAnswer, UavTileRequest } from './uavTiles.worker'

type Waiting = { resolve: (rgba: Uint8ClampedArray | null) => void; reject: (error: Error) => void }
let worker: Worker | null = null
const waiting = new Map<number, Waiting>()
const sets = new Map<string, readonly UavTileImage[]>()
let nextId = 1

/** Names a set of images for `uavTileUrl(set)`. A set's images never change under one name. */
export function registerUavTileSet(set: string, images: readonly UavTileImage[]) {
  if (!sets.has(set)) sets.set(set, images)
}

// The worker, and geotiff in it, start with the first tile that has an image, never with a page that draws none.
function tileWorker(): Worker {
  if (worker) return worker
  worker = new Worker(new URL('./uavTiles.worker.ts', import.meta.url), { type: 'module' })
  worker.onmessage = ({ data }: MessageEvent<UavTileAnswer>) => {
    const entry = waiting.get(data.id)
    if (!entry) return
    waiting.delete(data.id)
    if ('error' in data) entry.reject(new Error(data.error))
    else entry.resolve(data.rgba)
  }
  return worker
}

function readTile(images: UavTileImage[], z: number, x: number, y: number, signal: AbortSignal) {
  const id = nextId++
  const post = (message: UavTileRequest) => tileWorker().postMessage(message)
  return new Promise<Uint8ClampedArray | null>((resolve, reject) => {
    waiting.set(id, { resolve, reject })
    signal.addEventListener(
      'abort',
      () => {
        if (!waiting.delete(id)) return
        post({ type: 'abort', id })
        reject(signal.reason ?? new DOMException('The tile left the view.', 'AbortError'))
      },
      { once: true },
    )
    post({ type: 'tile', id, images, z, x, y })
  })
}

async function loadTile(params: { url: string }, abort: AbortController): Promise<{ data: ImageBitmap | null }> {
  const tile = parseUavTileUrl(params.url)
  if (!tile) throw Error(`Not a UAV tile: ${params.url}`)
  const images = imagesForTile(sets.get(tile.set) ?? [], tile.z, tile.x, tile.y)
  if (!images.length) return { data: null }
  const rgba = await readTile(images, tile.z, tile.x, tile.y, abort.signal)
  if (!rgba) return { data: null }
  return {
    data: await createImageBitmap(new ImageData(rgba as Uint8ClampedArray<ArrayBuffer>, UAV_TILE_SIZE, UAV_TILE_SIZE)),
  }
}

let registered = false
/** Registers the protocol once per page; safe to call on every render. */
export function registerUavTiles() {
  if (registered) return
  registered = true
  maplibregl.addProtocol(UAV_TILE_PROTOCOL, loadTile as unknown as Parameters<typeof maplibregl.addProtocol>[1])
}

/**
 * The page's side of `floodplain.worker.ts`: the `pgmaps-floodplain://` MapLibre protocol (each tile
 * read, decoded and warped in the worker; MapLibre aborts a tile that leaves the view and the abort
 * reaches the worker's read) and full-resolution transition counts. Browser only; the same pattern
 * as the Sentinel-2 tiles (`src/lib/sentinel2/tileProtocol.ts`).
 */
import * as maplibregl from 'maplibre-gl'
import { FLOODPLAIN_ASSET_PREFIX } from './stac'
import { FLOODPLAIN_TILE_PROTOCOL, FLOODPLAIN_TILE_SIZE, parseFloodplainTileUrl } from './tiles'
import type { TransitionCounts } from './transition'
import type { FloodplainWorkerAnswer, FloodplainWorkerRequest } from './floodplain.worker'

type Waiting = {
  resolve: (answer: FloodplainWorkerAnswer) => void
  reject: (error: Error) => void
  progress?: (done: number, total: number) => void
}
let worker: Worker | null = null
const waiting = new Map<number, Waiting>()
let nextId = 1

function floodplainWorker(): Worker {
  if (worker) return worker
  worker = new Worker(new URL('./floodplain.worker.ts', import.meta.url), { type: 'module' })
  worker.onmessage = ({ data }: MessageEvent<FloodplainWorkerAnswer>) => {
    const entry = waiting.get(data.id)
    if (!entry) return
    if ('progress' in data) {
      entry.progress?.(...data.progress)
      return
    }
    waiting.delete(data.id)
    if ('error' in data) entry.reject(new Error(data.error))
    else entry.resolve(data)
  }
  return worker
}

type Body = FloodplainWorkerRequest extends infer R ? (R extends { id: number } ? Omit<R, 'id'> : never) : never

function ask(body: Body, signal: AbortSignal, progress?: Waiting['progress']) {
  const id = nextId++
  return new Promise<FloodplainWorkerAnswer>((resolve, reject) => {
    if (signal.aborted) return reject(signal.reason ?? new DOMException('Aborted', 'AbortError'))
    waiting.set(id, { resolve, reject, progress })
    signal.addEventListener(
      'abort',
      () => {
        if (!waiting.delete(id)) return
        floodplainWorker().postMessage({ type: 'abort', id } satisfies FloodplainWorkerRequest)
        reject(signal.reason ?? new DOMException('Aborted', 'AbortError'))
      },
      { once: true },
    )
    floodplainWorker().postMessage({ ...body, id } as FloodplainWorkerRequest)
  })
}

async function loadTile(params: { url: string }, abort: AbortController): Promise<{ data: ImageBitmap | null }> {
  const tile = parseFloodplainTileUrl(params.url, FLOODPLAIN_ASSET_PREFIX)
  if (!tile) throw Error(`Not a floodplain tile: ${params.url}`)
  const answer = await ask({ type: 'tile', ...tile }, abort.signal)
  const rgba = 'rgba' in answer ? answer.rgba : null
  if (!rgba) return { data: null }
  return {
    data: await createImageBitmap(
      new ImageData(rgba as Uint8ClampedArray<ArrayBuffer>, FLOODPLAIN_TILE_SIZE, FLOODPLAIN_TILE_SIZE),
    ),
  }
}

let registered = false
/** Registers the protocol once per page; safe to call on every render. */
export function registerFloodplainTiles() {
  if (registered) return
  registered = true
  maplibregl.addProtocol(FLOODPLAIN_TILE_PROTOCOL, loadTile as unknown as Parameters<typeof maplibregl.addProtocol>[1])
}

/** A transition COG's counts at full resolution, inside `mask` (lon/lat polygons) when given. */
export async function tallyFloodplainCog(
  cogHref: string,
  epsg: number,
  mask: [number, number][][][] | null,
  signal: AbortSignal,
  onProgress?: (done: number, total: number) => void,
): Promise<TransitionCounts> {
  const answer = await ask({ type: 'tally', cogHref, epsg, mask }, signal, onProgress)
  if (!('counts' in answer)) throw Error('The worker sent no counts.')
  return new Map(answer.counts)
}

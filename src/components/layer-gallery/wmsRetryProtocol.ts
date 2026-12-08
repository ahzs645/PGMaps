/**
 * The browser side of `wmsRetry.ts`: MapLibre's handler for `pgmaps-wms-retry://` tiles, which reads each tile with its
 * layer's retries and hands MapLibre the picture's bytes. A tile still an error after its retries fails as any tile
 * does, and MapLibre asks for it again on the next view.
 */
import * as maplibregl from 'maplibre-gl'
import { readWmsWithRetries, tileUrlOfRetry, WMS_RETRY_PROTOCOL } from '@/lib/layerGallery/wmsRetry'

async function loadTile(params: { url: string }, abort: AbortController): Promise<{ data: ArrayBuffer }> {
  const tile = tileUrlOfRetry(params.url)
  const response = await readWmsWithRetries((url, init) => fetch(url, init), tile.url, {
    retries: tile.retries,
    expect: 'image',
    signal: abort.signal,
  })
  if (!response.ok || !(response.headers.get('content-type') ?? '').startsWith('image/'))
    throw Error(`The map service answered no picture for this tile (${response.status}).`)
  return { data: await response.arrayBuffer() }
}

let registered = false
/** Registers the protocol once per page; safe to call on every render. */
export function registerWmsRetryTiles() {
  if (registered) return
  registered = true
  maplibregl.addProtocol(WMS_RETRY_PROTOCOL, loadTile as unknown as Parameters<typeof maplibregl.addProtocol>[1])
}

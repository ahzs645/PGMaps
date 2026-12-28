/**
 * `pgmaps://lidarbc-cache/<key>.tif`: a cached LidarBC tile, by byte range, to the app's own page
 * only. It is another host of the scheme than the page's, so the answer carries CORS headers for
 * the page's origin and for no other. Node only, no Electron.
 */
import { stat } from 'node:fs/promises'
import { DESKTOP_SCHEME, LIDAR_BC_CACHE_HOST } from '../../../../src/lib/desktop/contract.ts'
import { fileResponse } from '../electron/fileResponse.ts'
import type { LidarBcTileCache } from './LidarBcTileCache.ts'

export function createLidarBcCacheHandler(
  cache: Pick<LidarBcTileCache, 'resolve'>,
  allowedOrigin: (origin: string) => boolean,
): (request: Request) => Promise<Response> {
  return async (request) => {
    let url: URL
    try {
      url = new URL(request.url)
    } catch {
      return new Response(null, { status: 400 })
    }
    if (url.protocol !== `${DESKTOP_SCHEME}:` || url.hostname !== LIDAR_BC_CACHE_HOST || url.port || url.username)
      return new Response(null, { status: 403 })
    const headers = new Headers({ 'X-Content-Type-Options': 'nosniff', 'Cache-Control': 'no-store', Vary: 'Origin' })
    const origin = request.headers.get('origin')
    if (origin && allowedOrigin(origin)) {
      headers.set('Access-Control-Allow-Origin', origin)
      headers.set('Access-Control-Expose-Headers', 'Content-Range, Content-Length, Accept-Ranges')
    }
    if (request.method === 'OPTIONS') {
      headers.set('Access-Control-Allow-Methods', 'GET, HEAD')
      headers.set('Access-Control-Allow-Headers', 'Range')
      return new Response(null, { status: 204, headers })
    }
    if (!['GET', 'HEAD'].includes(request.method)) return new Response(null, { status: 405, headers })
    const match = /^\/([0-9a-f]{64})\.tif$/.exec(url.pathname)
    const file = match ? await cache.resolve(match[1]) : null
    if (!file) return new Response(null, { status: 404, headers })
    try {
      headers.set('Content-Type', 'image/tiff')
      return fileResponse(request, file, await stat(file), headers)
    } catch {
      return new Response(null, { status: 404, headers })
    }
  }
}

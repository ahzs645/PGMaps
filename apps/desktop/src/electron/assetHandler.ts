/**
 * `pgmaps://app`: the built web app, and nothing else (never the checkout, userData or a chosen
 * folder). Routes without a file fall back to index.html for navigations only, so a missing data,
 * module, worker or tile file is a 404, never the page. Node only, no Electron.
 */
import fs from 'node:fs/promises'
import path from 'node:path'
import { DESKTOP_SCHEME } from '../../../../src/lib/desktop/contract.ts'
import { fileResponse } from './fileResponse.ts'

export const APP_HOST = 'app'
export const URL_ROOT = `${DESKTOP_SCHEME}://${APP_HOST}`

const MIME: Record<string, string> = {
  '.html': 'text/html; charset=utf-8',
  '.js': 'text/javascript',
  '.mjs': 'text/javascript',
  '.css': 'text/css',
  '.json': 'application/json',
  '.geojson': 'application/geo+json',
  '.svg': 'image/svg+xml',
  '.png': 'image/png',
  '.jpg': 'image/jpeg',
  '.jpeg': 'image/jpeg',
  '.webp': 'image/webp',
  '.avif': 'image/avif',
  '.gif': 'image/gif',
  '.ico': 'image/x-icon',
  '.wasm': 'application/wasm',
  '.woff': 'font/woff',
  '.woff2': 'font/woff2',
  '.ttf': 'font/ttf',
  '.otf': 'font/otf',
  '.pdf': 'application/pdf',
  '.txt': 'text/plain; charset=utf-8',
  '.csv': 'text/csv',
  '.xml': 'application/xml',
  '.kml': 'application/vnd.google-earth.kml+xml',
  '.gz': 'application/gzip',
  '.zip': 'application/zip',
  '.tif': 'image/tiff',
  '.tiff': 'image/tiff',
  '.pbf': 'application/x-protobuf',
  '.mp4': 'video/mp4',
  '.webm': 'video/webm',
  '.webmanifest': 'application/manifest+json',
  '.glb': 'model/gltf-binary',
  '.gltf': 'model/gltf+json',
  '.ktx2': 'image/ktx2',
}

export const CSP = [
  "default-src 'self'",
  "script-src 'self' 'wasm-unsafe-eval' blob:",
  "style-src 'self' 'unsafe-inline' https:",
  "img-src 'self' data: blob: https: http:",
  "font-src 'self' data: https:",
  // `pgmaps:` reaches the LidarBC tile cache (`lidarBcCacheHandler.ts`), another host of the scheme.
  `connect-src 'self' blob: data: https: http: wss: ws: ${DESKTOP_SCHEME}:`,
  "worker-src 'self' blob:",
  "frame-src 'self' blob: https:",
  "media-src 'self' blob: data: https:",
  "object-src 'none'",
  "base-uri 'self'",
  "frame-ancestors 'self'",
].join('; ')

export function isAppUrl(raw: string): boolean {
  try {
    const u = new URL(raw)
    return u.protocol === `${DESKTOP_SCHEME}:` && u.hostname === APP_HOST && !u.port && !u.username && !u.password
  } catch {
    return false
  }
}

/** The decoded path's segments, or `null` for anything that could leave the folder or name a hidden file. */
export function safeSegments(raw: string): string[] | null {
  const decoded = decodeURIComponent(raw)
  if (!decoded.startsWith('/') || /[\\:\0]/.test(decoded)) return null
  const parts = decoded.split('/').filter(Boolean)
  // eslint-disable-next-line no-control-regex
  if (parts.some((p) => p === '.' || p === '..' || p.startsWith('.') || /[<>:"|?*\x00-\x1f]/.test(p))) return null
  return parts
}

export function inside(root: string, file: string): boolean {
  const rel = path.relative(root, file)
  return rel === '' || (!path.isAbsolute(rel) && rel !== '..' && !rel.startsWith('..' + path.sep))
}

export async function createAssetHandler(assetDirectory: string): Promise<(request: Request) => Promise<Response>> {
  const root = await fs.realpath(assetDirectory)
  const index = await fs.realpath(path.join(root, 'index.html'))
  if (!inside(root, index) || !(await fs.stat(index)).isFile()) throw Error('PGMaps web build is missing index.html')
  async function find(parts: string[]) {
    try {
      let actual = await fs.realpath(path.join(root, ...parts))
      if (!inside(root, actual)) return null
      let info = await fs.stat(actual)
      if (info.isDirectory()) {
        actual = await fs.realpath(path.join(actual, 'index.html'))
        if (!inside(root, actual)) return null
        info = await fs.stat(actual)
      }
      return info.isFile() ? { actual, info } : null
    } catch (error) {
      if (['ENOENT', 'ENOTDIR', 'EACCES'].includes((error as NodeJS.ErrnoException).code ?? '')) return null
      throw error
    }
  }
  return async function handle(request) {
    try {
      if (!isAppUrl(request.url)) return new Response(null, { status: 403 })
      if (!['GET', 'HEAD'].includes(request.method))
        return new Response(null, { status: 405, headers: { Allow: 'GET, HEAD' } })
      let parts: string[] | null
      try {
        parts = safeSegments(new URL(request.url).pathname)
      } catch {
        parts = null
      }
      if (!parts) return new Response(null, { status: 400 })
      let found = await find(parts)
      const navigation = request.mode === 'navigate' || (request.headers.get('accept') ?? '').includes('text/html')
      const assetRoot = ['data', 'assets', 'engines', 'api'].includes(parts[0])
      if (!found && navigation && !assetRoot && !path.extname(parts.at(-1) ?? '')) found = await find(['index.html'])
      if (!found) return new Response(null, { status: 404 })
      return fileResponse(
        request,
        found.actual,
        found.info,
        new Headers({
          'Content-Type': MIME[path.extname(found.actual).toLowerCase()] ?? 'application/octet-stream',
          'Content-Security-Policy': CSP,
          'X-Content-Type-Options': 'nosniff',
          'Cache-Control': 'no-cache',
        }),
      )
    } catch (error) {
      console.error('PGMaps asset request failed:', (error as Error).message)
      return new Response(null, { status: 500 })
    }
  }
}

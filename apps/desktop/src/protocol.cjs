'use strict'

// Built assets only: never serve the checkout, userData, or a selected workspace.
const fs = require('node:fs/promises')
const { createReadStream } = require('node:fs')
const path = require('node:path')
const { Readable } = require('node:stream')

const SCHEME = 'pgmaps'
const HOST = 'app'
const URL_ROOT = SCHEME + '://' + HOST
const MIME = {
  '.html': 'text/html; charset=utf-8', '.js': 'text/javascript', '.mjs': 'text/javascript',
  '.css': 'text/css', '.json': 'application/json', '.geojson': 'application/geo+json',
  '.svg': 'image/svg+xml', '.png': 'image/png', '.jpg': 'image/jpeg', '.jpeg': 'image/jpeg',
  '.webp': 'image/webp', '.avif': 'image/avif', '.gif': 'image/gif', '.ico': 'image/x-icon',
  '.wasm': 'application/wasm', '.woff': 'font/woff', '.woff2': 'font/woff2',
  '.ttf': 'font/ttf', '.otf': 'font/otf', '.pdf': 'application/pdf',
  '.txt': 'text/plain; charset=utf-8', '.csv': 'text/csv', '.xml': 'application/xml',
  '.kml': 'application/vnd.google-earth.kml+xml', '.gz': 'application/gzip',
  '.zip': 'application/zip', '.tif': 'image/tiff', '.tiff': 'image/tiff',
  '.pbf': 'application/x-protobuf', '.mp4': 'video/mp4', '.webm': 'video/webm',
  '.webmanifest': 'application/manifest+json', '.glb': 'model/gltf-binary',
  '.gltf': 'model/gltf+json', '.ktx2': 'image/ktx2',
}
const CSP = [
  "default-src 'self'",
  "script-src 'self' 'wasm-unsafe-eval' blob:",
  "style-src 'self' 'unsafe-inline' https:",
  "img-src 'self' data: blob: https: http:",
  "font-src 'self' data: https:",
  "connect-src 'self' blob: data: https: http: wss: ws:",
  "worker-src 'self' blob:",
  "frame-src 'self' blob: https:",
  "media-src 'self' blob: data: https:",
  "object-src 'none'", "base-uri 'self'", "frame-ancestors 'self'",
].join('; ')

function isAppUrl(raw) {
  try {
    const u = new URL(raw)
    return u.protocol === SCHEME + ':' && u.hostname === HOST &&
      !u.port && !u.username && !u.password
  } catch {
    return false
  }
}

function safeSegments(raw) {
  const decoded = decodeURIComponent(raw)
  if (!decoded.startsWith('/') || /[\\:\0]/.test(decoded)) return null
  const parts = decoded.split('/').filter(Boolean)
  if (parts.some(p => p === '.' || p === '..' || p.startsWith('.') || /[<>:"|?*\x00-\x1f]/.test(p))) return null
  return parts
}

function inside(root, file) {
  const rel = path.relative(root, file)
  return rel === '' || (!path.isAbsolute(rel) && rel !== '..' && !rel.startsWith('..' + path.sep))
}

function parseRange(header, size) {
  if (!header) return null
  const match = /^bytes=(\d*)-(\d*)$/.exec(header)
  if (!match || (!match[1] && !match[2]) || size === 0) return false
  let start, end
  if (!match[1]) {
    const suffix = Number(match[2])
    if (!Number.isSafeInteger(suffix) || suffix <= 0) return false
    start = Math.max(0, size - suffix)
    end = size - 1
  } else {
    start = Number(match[1])
    end = match[2] ? Number(match[2]) : size - 1
    if (!Number.isSafeInteger(start) || !Number.isSafeInteger(end) || start >= size || end < start) return false
    end = Math.min(end, size - 1)
  }
  return { start, end }
}

async function createAssetHandler(assetDirectory) {
  const root = await fs.realpath(assetDirectory)
  const index = await fs.realpath(path.join(root, 'index.html'))
  if (!inside(root, index) || !(await fs.stat(index)).isFile()) throw Error('PGMaps web build is missing index.html')
  async function find(parts) {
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
      if (['ENOENT', 'ENOTDIR', 'EACCES'].includes(error.code)) return null
      throw error
    }
  }
  return async function handle(request) {
    try {
      if (!isAppUrl(request.url)) return new Response(null, { status: 403 })
      if (!['GET', 'HEAD'].includes(request.method)) {
        return new Response(null, { status: 405, headers: { Allow: 'GET, HEAD' } })
      }
      let parts
      try { parts = safeSegments(new URL(request.url).pathname) } catch { parts = null }
      if (!parts) return new Response(null, { status: 400 })
      let found = await find(parts)
      // Missing data, modules, worker or tile files must never become index.html.
      const navigation = request.mode === 'navigate' || (request.headers.get('accept') || '').includes('text/html')
      const assetRoot = ['data', 'assets', 'engines', 'api'].includes(parts[0])
      if (!found && navigation && !assetRoot && !path.extname(parts.at(-1) || '')) found = await find(['index.html'])
      if (!found) return new Response(null, { status: 404 })
      const { actual, info } = found
      const range = parseRange(request.headers.get('range'), info.size)
      const headers = new Headers({
        'Content-Type': MIME[path.extname(actual).toLowerCase()] || 'application/octet-stream',
        'Content-Security-Policy': CSP,
        'X-Content-Type-Options': 'nosniff',
        'Cache-Control': 'no-cache',
        'Accept-Ranges': 'bytes',
      })
      if (range === false) {
        headers.set('Content-Range', 'bytes */' + info.size)
        return new Response(null, { status: 416, headers })
      }
      headers.set('Content-Length', String(range ? range.end - range.start + 1 : info.size))
      if (range) headers.set('Content-Range', 'bytes ' + range.start + '-' + range.end + '/' + info.size)
      const body = request.method === 'HEAD' || info.size === 0
        ? null : Readable.toWeb(createReadStream(actual, range || {}))
      return new Response(body, { status: range ? 206 : 200, headers })
    } catch (error) {
      console.error('PGMaps asset request failed:', error.message)
      return new Response(null, { status: 500 })
    }
  }
}

module.exports = { SCHEME, URL_ROOT, isAppUrl, safeSegments, parseRange, createAssetHandler }

/* global Response, Request, Headers, URL, caches, console */
import { allowRead } from './gate.mjs'

const cors = {
  'Access-Control-Allow-Origin': '*',
  'Access-Control-Allow-Methods': 'GET, HEAD, OPTIONS',
  'Access-Control-Allow-Headers': '*',
  'Access-Control-Expose-Headers': 'ETag, Content-Length, Content-Range, Accept-Ranges, Last-Modified, Retry-After',
  'X-PGMaps-Delivery': 'r2-budget-v1',
}
const allowed = /^(bc|canada|canue|census|climate|environmental-burden)\//
function reply(status) {
  const headers = new Headers(cors)
  headers.set('Cache-Control', 'no-store')
  if (status === 503) headers.set('Retry-After', '60')
  if (status === 204) headers.set('Access-Control-Max-Age', '3600')
  return new Response(null, { status, headers })
}

function parseRange(value) {
  const match = /^bytes=(\d*)-(\d*)$/i.exec(value)
  if (!match) return null
  const start = Number(match[1])
  const end = Number(match[2])
  if (!Number.isSafeInteger(start) || !Number.isSafeInteger(end)) return null
  if (!match[1]) return end > 0 ? { suffix: end } : null
  if (!match[2]) return { offset: start }
  if (end < start || !Number.isSafeInteger(end - start + 1)) return null
  return { offset: start, length: end - start + 1 }
}

function response(body, status, headers, cache) {
  const h = new Headers(headers)
  h.set('X-PGMaps-Cache', cache)
  return new Response(body, { status, headers: h, encodeBody: 'manual' })
}

// Cache API rejects 206. Store exact slices as internal 200s, separate from
// whole files and query variants. Never fetch a full archive to fill a slice.
function cacheRequest(url, range) {
  const key = new URL(url)
  key.search = '?pgmaps-v2=' + encodeURIComponent(url.search) + '&slice=' + encodeURIComponent(range || '')
  return new Request(key)
}

export async function handle(request, env, ctx, cache) {
  const url = new URL(request.url)
  if (url.hostname !== 'data.map.ahmad.sh' || !allowed.test(url.pathname.slice(1))) return reply(403)
  let key
  try {
    key = decodeURIComponent(url.pathname.slice(1))
  } catch {
    return reply(400)
  }
  if (!allowed.test(key) || key.split('/').some((p) => !p || p === '.' || p === '..')) return reply(403)
  if (request.method === 'OPTIONS') return reply(204)
  const head = request.method === 'HEAD'
  if (!head && request.method !== 'GET') return reply(405)
  const h = request.headers
  let slice = head ? null : h.get('Range')
  const validator = h.get('If-Range')
  if (slice && validator) {
    // A changed validator requires a full response. Reserve both operations.
    if (!(await allowRead(env.READ_BUDGET))) return reply(503)
    const meta = await env.MAPS.head(key)
    if (!meta) return reply(404)
    if (validator !== meta.httpEtag && validator !== meta.uploaded.toUTCString()) slice = null
  }
  const range = slice === null ? undefined : parseRange(slice)
  if (range === null) return reply(416)

  const conditional = ['If-Match', 'If-None-Match', 'If-Modified-Since', 'If-Unmodified-Since', 'If-Range'].some((k) =>
    h.has(k),
  )
  const cacheKey =
    conditional || /no-cache|no-store|max-age=0/i.test(h.get('Cache-Control') || '') ? null : cacheRequest(url, slice)
  if (cacheKey) {
    const hit = await cache.match(cacheKey).catch(() => null)
    // The zone's browser TTL can override Cache-Control on a cache match.
    // Keep our own expiry and restore the object's exact browser policy.
    if (hit && Number(hit.headers.get('X-PGMaps-Until')) > Date.now()) {
      const original = new Headers(hit.headers)
      const policy = original.get('X-PGMaps-Policy')
      if (policy) original.set('Cache-Control', policy)
      else original.delete('Cache-Control')
      original.delete('X-PGMaps-Policy')
      original.delete('X-PGMaps-Until')
      return response(head ? null : hit.body, range ? 206 : 200, original, 'HIT')
    }
    await hit?.body?.cancel()
  }
  if (!(await allowRead(env.READ_BUDGET))) return reply(503)
  let object
  try {
    object = head && !conditional ? await env.MAPS.head(key) : await env.MAPS.get(key, { onlyIf: h, range })
  } catch (error) {
    if (range && /10039|not satisfiable|invalid range/i.test(error.message)) return reply(416)
    throw error
  }
  if (!object) return reply(404)
  const headers = new Headers(cors)
  object.writeHttpMetadata(headers)
  headers.set('ETag', object.httpEtag)
  headers.set('Last-Modified', object.uploaded.toUTCString())
  headers.set('Accept-Ranges', 'bytes')
  if ((!head || conditional) && !('body' in object)) {
    const status = h.has('If-None-Match') || h.has('If-Modified-Since') ? 304 : 412
    return response(null, status, headers, 'MISS')
  }
  if (head) {
    await object.body?.cancel()
    headers.set('Content-Length', String(object.size))
    return response(null, 200, headers, 'MISS')
  }
  if (range && !object.range) {
    await object.body.cancel()
    return reply(416)
  }
  const length = range ? object.range.length : object.size
  if (range) {
    const offset = object.range.offset
    headers.set('Content-Range', 'bytes ' + offset + '-' + (offset + length - 1) + '/' + object.size)
  }
  headers.set('Content-Length', String(length))
  const result = response(object.body, range ? 206 : 200, headers, 'MISS')
  const policy = headers.get('Cache-Control') || 'public, max-age=60'
  if (cacheKey && length <= 8 * 1024 * 1024 && !/private|no-store|no-cache|max-age=0/i.test(policy)) {
    const saved = new Headers(headers)
    const seconds = Number(/(?:^|,)\s*max-age=(\d+)/i.exec(policy)?.[1] ?? 60)
    saved.set('X-PGMaps-Until', String(Date.now() + seconds * 1000))
    if (headers.has('Cache-Control')) saved.set('X-PGMaps-Policy', policy)
    saved.set('Cache-Control', policy)
    const copy = new Response(result.clone().body, { headers: saved, encodeBody: 'manual' })
    ctx.waitUntil(cache.put(cacheKey, copy).catch(() => console.warn('pgmaps_cache_write_failed')))
  }
  return result
}

export default {
  async fetch(request, env, ctx) {
    try {
      return await handle(request, env, ctx, caches.default)
    } catch {
      console.error('pgmaps_data_request_failed')
      return reply(503)
    }
  },
}

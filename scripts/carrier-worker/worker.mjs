/* global atob, URL, Response, console, crypto */
import { allowRead } from '../data-worker/gate.mjs'
import { emptyTile } from './emptyTile.ts'
// A private R2 bucket, never a general object proxy. Only the reviewed release and
// explicitly enabled networks are addressable, including on a guessed direct URL.
import { PMTiles, ResolvedValueCache } from 'pmtiles'
import { carrierGroups, availableCarriers } from '../../src/maps/networks/carrierTiles.ts'
import { networkSourceLevels } from '../../src/maps/pgdata/networkSourceLevels.ts'

// The cache contains decoded directories only, never promises, request objects or tile bodies.
const directories = new ResolvedValueCache(96)
// 256 x 256 transparent RGBA. The grid decoder needs a real image even outside the saved area.
const emptyPng = Uint8Array.from(atob(emptyTile), (c) => c.charCodeAt(0))
const jsonType = 'application/json'
const pngType = 'image/png'
const mvtType = 'application/vnd.mapbox-vector-tile'

class BudgetUnavailable extends Error {}
async function read(env, method, key, options) {
  if (!(await allowRead(env.READ_BUDGET))) throw new BudgetUnavailable()
  return env.COVERAGE[method](key, options)
}

// A release is complete only when its last object matches the reviewed digest.
// Check direct requests too. A stored URL must not bypass the catalogue.
const inventories = new WeakMap()
async function inventory(env) {
  const cached = inventories.get(env.COVERAGE)
  if (cached?.release === env.RELEASE && Date.now() < cached.until) return cached.info
  const marker = await read(env, 'get', env.RELEASE + '/inventory.json')
  if (!marker) throw Error('Release incomplete')
  const bytes = await marker.arrayBuffer()
  const digest = new Uint8Array(await crypto.subtle.digest('SHA-256', bytes))
  const id = Array.from(digest.slice(0, 12), (byte) => byte.toString(16).padStart(2, '0')).join('')
  if (id !== env.RELEASE) throw Error('Wrong release')
  const info = await new Response(bytes).json()
  inventories.set(env.COVERAGE, { release: id, until: Date.now() + 60000, info })
  return info
}

function hasProvider(info, id) {
  return Number.isSafeInteger(info.providers[id]) && info.providers[id] > 0
}

function source(env, key) {
  return {
    getKey: () => key,
    async getBytes(offset, length, _signal, etag) {
      const object = await read(env, 'get', key, { range: { offset, length } })
      if (!object || (etag && etag !== object.etag)) throw Error('Missing or changed coverage archive')
      return { data: await object.arrayBuffer(), etag: object.etag }
    },
  }
}

export default {
  async fetch(request, env) {
    const { pathname, searchParams } = new URL(request.url)
    const respond = (status, body = null, type = jsonType, ttl = 0) =>
      new Response(request.method === 'HEAD' ? null : body, {
        status,
        headers: {
          'content-type': type,
          'x-content-type-options': 'nosniff',
          'access-control-allow-origin': '*',
          'access-control-allow-methods': 'GET, HEAD, OPTIONS',
          'cache-control': ttl ? 'public, max-age=' + ttl : 'no-store',
        },
      })
    if (request.method === 'OPTIONS') return respond(204)
    if (!['GET', 'HEAD'].includes(request.method)) return respond(405)
    const enabled =
      /^[a-f0-9]{24}$/.test(env.RELEASE) && Array.isArray(env.PROVIDERS) ? availableCarriers(env.PROVIDERS) : []
    const root = env.RELEASE + '/'
    try {
      if (pathname === '/catalog.json') {
        const info = enabled.length ? await inventory(env) : null
        const ready = enabled.filter((id) => hasProvider(info, id))
        const result =
          searchParams.get('details') === '1'
            ? { providers: ready, dates: Object.fromEntries(ready.map((id) => [id, info.dates?.[id]])) }
            : ready
        return respond(200, JSON.stringify(result), jsonType, 60)
      }
      const provider = enabled.find((id) => pathname.startsWith('/' + id + '/output/'))
      if (!provider) return respond(404)
      const prefix = provider + '/output/'
      const rest = pathname.slice(1 + prefix.length)
      const layers = carrierGroups[provider].layers
      const manifest = rest === (provider === 'rogers' ? 'tiles/sync-manifest.json' : 'manifest.json')
      const polygon = provider === 'bell' && layers.some((layer) => rest === 'polygons/' + layer.id + '.geojson.gz')
      if (manifest || polygon) {
        if (!hasProvider(await inventory(env), provider)) return respond(404)
        const key = root + prefix + rest
        const file = await read(env, request.method === 'HEAD' ? 'head' : 'get', key)
        return file ? respond(200, file.body, polygon ? 'application/gzip' : jsonType, 300) : respond(503)
      }
      const xyz = /^tiles\/([a-z0-9_-]+)\/(\d{1,2})\/(\d{1,4})\/(\d{1,4})\.(mvt|png)$/.exec(rest)
      if (!xyz || !layers.some((layer) => layer.id === xyz[1]) || (xyz[5] === 'mvt') !== (provider === 'telus'))
        return respond(404)
      const [, id] = xyz
      const [z, x, y] = xyz.slice(2, 5).map(Number)
      if (!networkSourceLevels(provider, id, String(z)) || x >= 2 ** z || y >= 2 ** z) return respond(404)
      if (!hasProvider(await inventory(env), provider)) return respond(404)
      const archive = new PMTiles(source(env, root + prefix + id + '.pmtiles'), directories)
      const tile = await archive.getZxy(z, x, y)
      if (provider === 'telus') return tile ? respond(200, tile.data, mvtType, 300) : respond(204, null, mvtType, 300)
      return respond(200, tile?.data ?? emptyPng, pngType, 300)
    } catch (error) {
      if (error instanceof BudgetUnavailable) {
        const result = respond(503)
        result.headers.set('Retry-After', '60')
        return result
      }
      // A broken archive must never masquerade as an empty part of the footprint.
      console.error(JSON.stringify({ event: 'coverage_read_failed', release: env.RELEASE }))
      return respond(503)
    }
  },
}

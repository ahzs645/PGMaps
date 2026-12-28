import test from 'node:test'
import assert from 'node:assert/strict'
import { mkdtemp, readdir, readFile, rm } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import path from 'node:path'
import { createLidarBcCacheHandler } from './lidarBcCacheHandler.ts'
import { createLidarBcTileCache, looksLikeTiff, tileKey } from './LidarBcTileCache.ts'

const BASE = 'https://nrs.objectstore.gov.bc.ca/gdwuts/093/093g/2024/dem/'
const tiff = (size: number) => {
  const bytes = new Uint8Array(new ArrayBuffer(size)).map((_, i) => i % 251)
  bytes.set([0x49, 0x49, 0x2a, 0x00])
  return bytes
}

/** A fake object store: `files` by URL; counts requests; `cut` answers with fewer bytes than it states. */
function store(files: Record<string, Uint8Array<ArrayBuffer>>, { cut = false } = {}) {
  const calls: string[] = []
  const fetcher = (async (input: string | URL | Request, init?: RequestInit) => {
    const url = String(input)
    calls.push(url)
    init?.signal?.throwIfAborted()
    const body = files[url]
    if (!body) return new Response(null, { status: 404 })
    return new Response(cut ? body.slice(0, body.length - 10) : body, {
      headers: { 'content-length': String(body.length) },
    })
  }) as typeof fetch
  return { fetcher, calls }
}

async function folder(t: test.TestContext) {
  const dir = await mkdtemp(path.join(tmpdir(), 'pgmaps-lidarbc-'))
  t.after(() => rm(dir, { recursive: true, force: true }))
  return dir
}

test('recognizes TIFF and BigTIFF headers only', () => {
  assert.equal(looksLikeTiff(Uint8Array.from([0x49, 0x49, 0x2a, 0])), true)
  assert.equal(looksLikeTiff(Uint8Array.from([0x4d, 0x4d, 0, 0x2b])), true)
  assert.equal(looksLikeTiff(new TextEncoder().encode('<!DOCTYPE')), false)
})

test('downloads once, then serves from disk across restarts, with progress', async (t) => {
  const dir = await folder(t)
  const url = `${BASE}a.tif`
  const { fetcher, calls } = store({ [url]: tiff(3 * 1024 ** 2 + 5) })
  const states: string[] = []
  const cache = createLidarBcTileCache({ folder: dir, fetcher })
  const [first] = await cache.fetch([url], { onProgress: (p) => states.push(p.state) })
  assert.equal(first.fromCache, false)
  assert.equal(first.bytes, 3 * 1024 ** 2 + 5)
  assert.equal(first.cacheUrl, `pgmaps://lidarbc-cache/${tileKey(url)}.tif`)
  assert.deepEqual([states[0], states.at(-1)], ['downloading', 'done'])
  assert.ok(states.filter((s) => s === 'downloading').length >= 2)
  const reopened = createLidarBcTileCache({ folder: dir, fetcher })
  const [again] = await reopened.fetch([url], {})
  assert.equal(again.fromCache, true)
  assert.equal(calls.length, 1)
  assert.deepEqual(await reopened.summary(), { files: 1, bytes: first.bytes, budgetBytes: 20e9 })
})

test('refuses URLs outside the object store before fetching', async (t) => {
  const { fetcher, calls } = store({})
  const cache = createLidarBcTileCache({ folder: await folder(t), fetcher })
  await assert.rejects(cache.fetch(['https://example.com/a.tif'], {}), /Only LidarBC/)
  assert.equal(calls.length, 0)
})

test('keeps nothing from a short, failed, non-TIFF or cancelled download', async (t) => {
  const dir = await folder(t)
  const url = `${BASE}b.tif`
  await assert.rejects(
    createLidarBcTileCache({ folder: dir, fetcher: store({ [url]: tiff(5000) }, { cut: true }).fetcher }).fetch(
      [url],
      {},
    ),
    /stopped at 4990 of 5000/,
  )
  await assert.rejects(createLidarBcTileCache({ folder: dir, fetcher: store({}).fetcher }).fetch([url], {}), /HTTP 404/)
  const html = new TextEncoder().encode('<!DOCTYPE html><p>error</p>')
  await assert.rejects(
    createLidarBcTileCache({ folder: dir, fetcher: store({ [url]: html }).fetcher }).fetch([url], {}),
    /not a GeoTIFF/,
  )
  const controller = new AbortController()
  controller.abort()
  await assert.rejects(
    createLidarBcTileCache({ folder: dir, fetcher: store({ [url]: tiff(10) }).fetcher }).fetch([url], {
      signal: controller.signal,
    }),
  )
  assert.deepEqual(
    (await readdir(dir)).filter((f) => f.endsWith('.tif') || f.endsWith('.part')),
    [],
  )
})

test('evicts the least recently used tiles past the budget, never this request’s', async (t) => {
  const dir = await folder(t)
  const [a, b, c] = ['a', 'b', 'c'].map((n) => `${BASE}${n}.tif`)
  const { fetcher } = store({ [a]: tiff(1000), [b]: tiff(1000), [c]: tiff(1000) })
  let clock = 0
  const cache = createLidarBcTileCache({ folder: dir, fetcher, budgetBytes: 2500, now: () => ++clock })
  await cache.fetch([a], {})
  await cache.fetch([b], {})
  await cache.fetch([a], {}) // a is now more recent than b
  await cache.fetch([c], {})
  assert.equal(await cache.resolve(tileKey(b)), null)
  assert.ok(await cache.resolve(tileKey(a)))
  assert.ok(await cache.resolve(tileKey(c)))
  // A request larger than the budget keeps all its own tiles.
  await cache.fetch([a, b, c], {})
  assert.equal((await cache.summary()).files, 3)
  await cache.clear()
  assert.deepEqual(await cache.summary(), { files: 0, bytes: 0, budgetBytes: 2500 })
})

test('the cache scheme serves a held tile by range to the app page only', async (t) => {
  const dir = await folder(t)
  const url = `${BASE}d.tif`
  const cache = createLidarBcTileCache({ folder: dir, fetcher: store({ [url]: tiff(100) }).fetcher })
  const [tile] = await cache.fetch([url], {})
  const handler = createLidarBcCacheHandler(cache, (origin) => origin === 'pgmaps://app')
  const ranged = await handler(new Request(tile.cacheUrl, { headers: { range: 'bytes=0-3', origin: 'pgmaps://app' } }))
  assert.equal(ranged.status, 206)
  assert.equal(ranged.headers.get('access-control-allow-origin'), 'pgmaps://app')
  assert.deepEqual([...new Uint8Array(await ranged.arrayBuffer())], [0x49, 0x49, 0x2a, 0])
  const foreign = await handler(new Request(tile.cacheUrl, { headers: { origin: 'https://example.com' } }))
  assert.equal(foreign.headers.get('access-control-allow-origin'), null)
  const preflight = await handler(
    new Request(tile.cacheUrl, { method: 'OPTIONS', headers: { origin: 'pgmaps://app' } }),
  )
  assert.equal(preflight.status, 204)
  assert.match(preflight.headers.get('access-control-allow-headers') ?? '', /Range/)
  assert.equal((await handler(new Request(`pgmaps://lidarbc-cache/${'0'.repeat(64)}.tif`))).status, 404)
  assert.equal((await handler(new Request('pgmaps://lidarbc-cache/../index.json'))).status, 404)
  assert.equal((await handler(new Request(tile.cacheUrl.replace('lidarbc-cache', 'app')))).status, 403)
  assert.equal((await handler(new Request(tile.cacheUrl, { method: 'POST' }))).status, 405)
  // The index names the URL each tile came from.
  const index = JSON.parse(await readFile(path.join(dir, 'index.json'), 'utf8'))
  assert.equal(index[tileKey(url)].url, url)
})
